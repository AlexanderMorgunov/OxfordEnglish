import { z } from 'zod';
import { COURSE_ID, database, fingerprint, key, type Pending } from './course-files';
import { PUBLIC_PACK_BASE, setGeneralFiles } from './loader';
import { parseBundle, telephoningMediaPaths } from './private-telephoning';
import { CourseIndex, Day, GrammarReference, PackManifest } from './schema';

export const GENERAL = 'dev-english-a2';
const File = z.object({
  path: z.string().max(240).regex(/^(bundle|manifest\.json|course\.json|grammar\.json|days\/[\w.-]+\.json|media\/(audio|images)\/[\w.-]+\.(mp3|wav|jpg|png|svg))$/),
  hash: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.number().int().positive().max(8388608),
});
const Index = z.object({
  format: z.literal(1), revision: z.number().int().positive().safe(), id: z.string(), version: z.string().max(64),
  notes: z.object({ ru: z.string().max(800).optional(), en: z.string().max(800).optional() }).optional(),
  files: z.array(File).min(1).max(20000),
});
export type Entry = z.infer<typeof File>;
type Release = z.infer<typeof Index>;
export function parseRelease(input: unknown, general: boolean) {
  const release = Index.parse(input);
  const paths = new Set(release.files.map(f => f.path));
  const required = general ? ['course.json', 'manifest.json', 'grammar.json'] : ['bundle'];
  if (release.id !== (general ? GENERAL : COURSE_ID) || paths.size !== release.files.length ||
      required.some(path => !paths.has(path)) || release.files.some(({ path }) =>
        path.includes('..') || (general ? path === 'bundle' : path !== 'bundle' && !path.startsWith('media/')))) {
    throw new Error('Invalid course release');
  }
  return release;
}

function older(a: string, b: string) {
  const numbers = (version: string) => version.split('.').map(Number);
  const left = numbers(a);
  const right = numbers(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff < 0;
  }
  return false;
}

let bundled: Release | undefined;
let baseline: string | undefined;
const active = new Map<string, Blob>();
export async function prepareGeneral() {
  const response = await fetch(PUBLIC_PACK_BASE + '/updates.json', { signal: AbortSignal.timeout(5000) });
  const blob = await response.blob();
  bundled = parseRelease(JSON.parse(await blob.text()), true);
  baseline = await fingerprint(new Blob([JSON.stringify(bundled.files)]));
  const previous = await database.installs.get(GENERAL);
  if (previous && previous.hash !== baseline) {
    const saved = previous.snapshot;
    const available = new Map(bundled.files.map(file => [file.path, file.hash]));
    for (const [path, hash] of await hashes(GENERAL)) available.set(path, hash);
    const compatible = saved?.files?.every(file => available.get(file.path) === file.hash);
    if (saved && compatible && (saved.revision > bundled.revision || older(bundled.version, saved.version))) {
      await database.installs.update(GENERAL, { hash: baseline });
    } else {
      await database.transaction('rw', database.files, database.installs, database.pending, async () => {
        await database.files.where('owner').anyOf(GENERAL, 'stage:' + GENERAL).delete();
        await database.installs.delete(GENERAL);
        await database.pending.delete(GENERAL);
      });
    }
  }
  await activate(GENERAL).catch(() => undefined);
  active.clear();
  await database.files.where('owner').equals(GENERAL).each(row => {
    active.set(row.key.slice(GENERAL.length + 1), row.data);
  });
  setGeneralFiles(active);
}

async function hashes(owner: string) {
  const result = new Map<string, string>();
  await database.files.where('owner').equals(owner).each(row => {
    result.set(row.key.slice(owner.length + 1), row.hash);
  });
  return result;
}

export async function planDelta(owner: string, release: Release) {
  const general = owner === GENERAL;
  const installed = await database.installs.get(owner);
  if (general ? !bundled : !installed?.ready) throw new Error('Course unavailable');
  const snapshot = installed?.snapshot;
  const version = snapshot?.version ?? (general ? bundled?.version : undefined);
  if ((version && older(release.version, version)) || (snapshot && release.revision < snapshot.revision)) {
    throw new Error('Stale course release');
  }
  const current = new Map(general ? bundled?.files.map(file => [file.path, file.hash]) : []);
  const excluded = general ? installed?.removed ?? [] : [];
  for (const path of excluded) current.delete(path);
  for (const [path, hash] of await hashes(owner)) current.set(path, hash);
  const changed = release.files.filter(file => file.hash !== current.get(file.path));
  const paths = new Set(release.files.map(file => file.path));
  const removed = [...current.keys()].filter(path => !paths.has(path));
  const staged = await hashes('stage:' + owner);
  const missing = changed.filter(file => staged.get(file.path) !== file.hash);
  return { owner, release, changed, removed, missing, bytes: missing.reduce((sum, f) => sum + f.bytes, 0) };
}

export type Delta = Awaited<ReturnType<typeof planDelta>>;
export async function stageFile(owner: string, file: Entry, data: Blob, check: () => void) {
  if (data.size !== file.bytes || await fingerprint(data) !== file.hash) throw new Error('Course file damaged');
  check();
  const stage = 'stage:' + owner;
  await database.files.put({ key: key(stage, file.path), owner: stage, data, hash: file.hash });
}

async function validate(delta: Delta) {
  const { owner, release, changed } = delta;
  const files = new Set(release.files.map(f => f.path));
  const updates = new Set(changed.map(f => f.path));
  const read = async (path: string) => {
    const source = updates.has(path) ? 'stage:' + owner : owner;
    const data = (await database.files.get(key(source, path)))?.data;
    if (data) return data;
    if (owner !== GENERAL || !files.has(path)) throw new Error('Missing file');
    return (await fetch(PUBLIC_PACK_BASE + '/' + path)).blob();
  };
  const checkDay = (day: Day) => {
    if (telephoningMediaPaths(day).some(path => !files.has(path))) throw new Error('Missing lesson media');
  };
  if (owner !== GENERAL) {
    const pack = await parseBundle(await read('bundle'));
    pack.days.forEach(checkDay);
    return;
  }
  const json = async (path: string) => JSON.parse(await (await read(path)).text());
  const course = CourseIndex.parse(await json('course.json'));
  if (course.id !== GENERAL || PackManifest.parse(await json('manifest.json')).id !== GENERAL) throw new Error('Wrong course');
  if (updates.has('grammar.json')) GrammarReference.parse(await json('grammar.json'));
  for (const id of course.units.flatMap(unit => unit.dayIds)) {
    const path = 'days/' + id + '.json';
    if (!files.has(path)) throw new Error('Missing lesson');
    if (!updates.has(path) && !delta.removed.length) continue;
    const day = Day.parse(await json(path));
    if (day.id !== id) throw new Error('Wrong lesson');
    checkDay(day);
  }
}

export async function finishDelta(delta: Delta, check: () => void) {
  await validate(delta);
  const { owner, changed, removed, release } = delta;
  const pending: Pending = {
    snapshot: { version: release.version, revision: release.revision,
      files: owner === GENERAL ? release.files.map(({ path, hash }) => ({ path, hash })) : undefined },
    owner, changed: changed.map(({ path, hash }) => ({ path, hash })), removed,
    hash: owner === GENERAL ? baseline! : release.files.find(f => f.path === 'bundle')!.hash,
    bytes: release.files.reduce((sum, f) => sum + f.bytes, 0),
  };
  check();
  await database.pending.put(pending);
}

// Only switch snapshots before the first loader runs. A failed transaction keeps the old files.
export async function activate(owner: string) {
  const pending = await database.pending.get(owner);
  if (!pending) return;
  const stage = 'stage:' + owner;
  for (let i = 0; i < pending.changed.length; i += 8) {
    const batch = pending.changed.slice(i, i + 8);
    const rows = await database.files.bulkGet(batch.map(file => key(stage, file.path)));
    const verified = await Promise.all(rows.map(async (row, index) =>
      row && row.hash === batch[index]!.hash && row.hash === await fingerprint(row.data)));
    if (!verified.every(Boolean)) {
      await database.files.bulkDelete(batch.filter((_, index) => !verified[index]).map(file => key(stage, file.path)));
      await database.pending.delete(owner);
      throw new Error('Incomplete update');
    }
  }
  await database.transaction('rw', database.files, database.installs, database.pending, async () => {
    if (owner === GENERAL ? pending.hash !== baseline : !(await database.installs.get(owner))?.ready) {
      await database.pending.delete(owner);
      return;
    }
    for (const { path, hash } of pending.changed) {
      const row = await database.files.get(key(stage, path));
      if (!row || row.hash !== hash) throw new Error('Incomplete update');
      await database.files.put({ ...row, owner, key: key(owner, path) });
    }
    await database.files.bulkDelete(pending.removed.map(path => key(owner, path)));
    await database.files.where('owner').equals(stage).delete();
    const { bytes, hash } = pending;
    const removed = new Set((await database.installs.get(owner))?.removed);
    for (const path of pending.removed) removed.add(path);
    for (const { path } of pending.changed) removed.delete(path);
    await database.installs.put({ owner, hash, bytes, snapshot: pending.snapshot, total: bytes, ready: true,
      removed: owner === GENERAL ? [...removed] : undefined });
    await database.pending.delete(owner);
  }).catch(async error => {
    await database.pending.delete(owner);
    throw error;
  });
}
