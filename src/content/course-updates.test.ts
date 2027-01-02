import { Blob as NativeBlob } from 'node:buffer';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { checkCourse, useUpdates } from './course-updates';

const mocks = vi.hoisted(() => ({
  read: vi.fn(), status: vi.fn(), stage: vi.fn(), finish: vi.fn(), eligible: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => mocks }));
vi.mock('@/features/games/availability', () => ({
  usesCourseDownloads: () => true, telephoningAccessAllowed: () => true,
  useTelephoningAvailability: { getState: () => ({ access: 'allowed' }) },
}));
vi.mock('./course-files', () => ({
  database: { pending: { get: async () => undefined } },
  useCourseFiles: { getState: mocks.eligible },
}));
vi.mock('./private-telephoning', () => ({}));
vi.mock('./course-delta', () => ({
  GENERAL: 'general', stageFile: mocks.stage, finishDelta: mocks.finish,
  parseRelease: (value: unknown) => value,
  planDelta: async (_owner: string, release: { files: { bytes: number }[] }) => ({
    release, bytes: release.files[0]!.bytes, changed: release.files, removed: [], missing: release.files,
  }),
}));

const offer = (bytes: number) => ({ data: btoa(JSON.stringify({ files: [{ path: 'course.json', hash: 'abc', bytes }] })) });
beforeEach(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.resetAllMocks();
  useUpdates.setState({ auto: false, general: { phase: 'idle' } });
});
afterEach(() => vi.unstubAllGlobals());

it('asks again if the release changed between the offer and the tap', async () => {
  mocks.read.mockResolvedValueOnce(offer(30)).mockResolvedValueOnce(offer(1000000));
  await checkCourse('general');
  await checkCourse('general', true);
  expect(useUpdates.getState().general).toMatchObject({ phase: 'available', delta: { bytes: 1000000 } });
  expect(mocks.stage).not.toHaveBeenCalled();
});

it('requires confirmed Wi-Fi and binds the automatic file request to that network', async () => {
  useUpdates.setState({ auto: true });
  mocks.status.mockRejectedValueOnce(new Error('unknown')).mockResolvedValue({ wifi: true });
  mocks.read.mockResolvedValue(offer(20));
  await checkCourse('general');
  expect(mocks.read).toHaveBeenCalledTimes(1);
  await checkCourse('general');
  expect(mocks.read).toHaveBeenLastCalledWith({ path: 'course.json', hash: 'abc', wifiOnly: true });
  expect(mocks.finish).toHaveBeenCalledOnce();
});

it('does not fetch private metadata for an uninstalled course', async () => {
  mocks.eligible.mockReturnValue({ phase: 'empty' });
  await checkCourse('phone');
  expect(mocks.read).not.toHaveBeenCalled();
});
