import { Blob as NativeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { COURSE_ID, courseOwner, database, fingerprint, key, removeFiles } from './course-files';
import { activate, finishDelta, parseRelease, planDelta, stageFile } from './course-delta';

const account = vi.hoisted(() => ({ accountId: 'a', status: 'authenticated' }));
vi.mock('@/features/account/store', () => ({ useAccount: { getState: () => account } }));
vi.mock('./private-telephoning', () => ({
  parseBundle: async () => ({ days: new Map() }),
  telephoningMediaPaths: () => [],
}));

const check = () => {};
const owner = courseOwner();
const path = 'media/audio/one.mp3';
async function entry(path: string, text: string) {
  const data = new Blob([text]);
  return { path, hash: await fingerprint(data), bytes: data.size };
}
async function release() {
  return parseRelease({ id: COURSE_ID, format: 1, revision: 2, version: '1', files: [
    await entry('bundle', 'new'), await entry(path, 'new audio'), await entry('media/audio/two.mp3', 'same'),
  ] }, false);
}
beforeEach(async () => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('crypto', webcrypto);
  account.accountId = 'a';
  await removeFiles();
  for (const [name, value] of [['bundle', 'old'], [path, 'old audio'], ['media/audio/two.mp3', 'same']] as const) {
    const data = new Blob([value]);
    await database.files.put({ key: key(owner, name), owner, data, hash: await fingerprint(data) });
  }
  await database.installs.put({ owner, hash: 'old', bytes: 16, total: 16, ready: true });
});
afterEach(() => { vi.unstubAllGlobals(); });
const current = async () => (await database.files.get(key(owner, 'bundle')))?.data.text();

it('downloads only changed bytes, resumes after an interruption and switches together on restart', async () => {
  const next = await release();
  const plan = await planDelta(owner, next);
  expect(plan.bytes).toBe(12);
  await stageFile(owner, plan.missing[0]!, new Blob(['new']), check);
  await expect(stageFile(owner, plan.missing[1]!, new Blob(['bad audio']), check)).rejects.toThrow();
  await activate(owner);
  expect(await current()).toBe('old');
  const resume = await planDelta(owner, next);
  expect(resume.missing.map(f => f.path)).toEqual([path]);
  await stageFile(owner, resume.missing[0]!, new Blob(['new audio']), check);
  await finishDelta(resume, check);
  expect(await current()).toBe('old');
  await activate(owner);
  expect(await current()).toBe('new');
  expect((await planDelta(owner, next)).changed).toEqual([]);
  await expect(planDelta(owner, { ...next, revision: 1 })).rejects.toThrow('Stale');
  await expect(planDelta(owner, { ...next, version: '0.9' })).rejects.toThrow('Stale');
});

it('rolls back an incomplete transaction and removes pending data with the course', async () => {
  const delta = await planDelta(owner, await release());
  await stageFile(owner, delta.missing[0]!, new Blob(['new']), check);
  await finishDelta(delta, check);
  await expect(activate(owner)).rejects.toThrow('Incomplete update');
  expect(await current()).toBe('old');
  await removeFiles();
  expect(await database.pending.get(owner)).toBeUndefined();
  expect(await database.files.where('owner').equals('stage:' + owner).count()).toBe(0);
});

it('rechecks actual bytes on startup and allows another download after corruption', async () => {
  const next = await release();
  const delta = await planDelta(owner, next);
  await stageFile(owner, delta.missing[0]!, new Blob(['new']), check);
  await stageFile(owner, delta.missing[1]!, new Blob(['new audio']), check);
  await finishDelta(delta, check);
  await database.files.update(key('stage:' + owner, path), { data: new Blob(['bad audio']) });
  await expect(activate(owner)).rejects.toThrow('Incomplete update');
  expect(await current()).toBe('old');
  expect(await database.pending.get(owner)).toBeUndefined();
  expect((await planDelta(owner, next)).missing.map(f => f.path)).toEqual([path]);
});

it('rejects traversal, duplicate files, a different course and revoked writes', async () => {
  const next = await release();
  expect(() => parseRelease(next, true)).toThrow();
  expect(() => parseRelease({ ...next, files: next.files.concat(next.files) }, false)).toThrow();
  next.files[1]!.path = 'media/audio/../private.mp3';
  expect(() => parseRelease(next, false)).toThrow();
  await expect(stageFile(owner, next.files[0]!, new Blob(['new']), () => { throw new Error('revoked'); })).rejects.toThrow('revoked');
  expect(await database.files.where('owner').equals('stage:' + owner).count()).toBe(0);
});
