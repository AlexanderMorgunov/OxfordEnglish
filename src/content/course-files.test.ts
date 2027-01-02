import { Blob as NativeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { courseOwner, handleNetworkLoss, inspectFiles, installFiles, pauseFiles, readFile, removeFiles, useCourseFiles } from './course-files';

const account = vi.hoisted(() => ({ accountId: 'a', status: 'authenticated' }));
vi.mock('@/features/account/store', () => ({ useAccount: { getState: () => account } }));
vi.mock('@/shared/lib/platform', () => ({ isNativePlatform: () => true }));

const source = {
  bundle: async () => ({ data: new Blob(['json']), paths: ['one', 'two', 'one'] }),
  urls: async (paths: string[]) => Object.fromEntries(paths.map(path => [path, 'https://example.test/' + path])),
  allowed: () => true,
};
beforeEach(async () => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('crypto', webcrypto);
  account.accountId = 'a';
  vi.stubGlobal('navigator', { onLine: true });
  await removeFiles();
});
afterEach(() => { vi.unstubAllGlobals(); });

it('deduplicates media, survives reopening and keeps storage scoped to the account', async () => {
  const fetcher = vi.fn(async () => new Response('audio'));
  vi.stubGlobal('fetch', fetcher);
  await installFiles(source);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await inspectFiles();
  expect(useCourseFiles.getState()).toMatchObject({ phase: 'ready', bytes: 14 });
  const owner = courseOwner();
  account.accountId = 'b';
  await inspectFiles();
  expect(useCourseFiles.getState().phase).toBe('empty');
  const signal = new AbortController().signal;
  await expect(readFile('one', owner, signal)).rejects.toThrow();
  account.accountId = 'a';
  expect(await (await readFile('one', owner, signal)).text()).toBe('audio');
  await removeFiles();
  await expect(readFile('one', owner, signal)).rejects.toThrow();
});

it('does not publish partial or stale downloads, resumes only missing media', async () => {
  const requests: string[][] = [];
  vi.stubGlobal('fetch', async () => new Response('audio'));
  const paths = Array.from({ length: 81 }, (_, i) => String(i));
  const download = () => installFiles({
    ...source, bundle: async () => ({ data: new Blob(['a']), paths }),
    urls: async batch => {
      requests.push([...batch]);
      if (requests.length === 2) pauseFiles();
      return source.urls(batch);
    },
  });
  await download();
  await inspectFiles();
  expect(useCourseFiles.getState().phase).toBe('paused');
  await download();
  expect(requests.map(batch => batch.length)).toEqual([80, 1, 1]);
  expect(useCourseFiles.getState().phase).toBe('ready');
});

it('keeps a partial transfer resumable if the network error arrives before Android reports the loss', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
  await installFiles(source);
  expect(useCourseFiles.getState().phase).toBe('error');
  handleNetworkLoss();
  expect(useCourseFiles.getState()).toMatchObject({ phase: 'paused', bytes: 4 });
});

it('checks storage and refuses an interrupted account switch', async () => {
  vi.stubGlobal('navigator', { onLine: true, storage: { estimate: async () => ({ quota: 100 }) } });
  await installFiles(source);
  expect(useCourseFiles.getState().phase).toBe('space');
  vi.stubGlobal('navigator', { onLine: true });
  await installFiles({ ...source, bundle: async () => {
    account.accountId = 'b';
    return source.bundle();
  } });
  await inspectFiles();
  expect(useCourseFiles.getState().phase).toBe('empty');
});
