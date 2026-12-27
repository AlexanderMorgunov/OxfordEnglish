import { afterEach, expect, test, vi } from 'vitest';
import { cancelAudioInput, claimAudioInput } from '@/shared/lib/audio-input';
import { recordTake } from './recording';

vi.mock('@/shared/lib/audio', () => ({ prepareAudioInput: vi.fn(async () => {}) }));

afterEach(() => {
  cancelAudioInput();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('late microphone permission cannot revive a closed rehearsal or retain its stream', async () => {
  const stop = vi.fn(), started = vi.fn(), finish = vi.fn();
  let grant!: (value: unknown) => void;
  const getUserMedia = vi.fn(() => new Promise(resolve => { grant = resolve; }));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  const session = recordTake(started, finish);
  await Promise.resolve();
  expect(getUserMedia).toHaveBeenCalledOnce();
  session.cancel();
  grant({ getTracks: () => [{ stop }] });
  await Promise.resolve();
  expect(stop).toHaveBeenCalledOnce();
  expect(started).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
  const release = claimAudioInput(vi.fn());
  expect(release).not.toBeNull();
  release?.();
});

test('a busy microphone is left with its existing owner', async () => {
  const owner = vi.fn(), finish = vi.fn();
  const release = claimAudioInput(owner);
  const session = recordTake(vi.fn(), finish);
  await Promise.resolve();
  expect(finish).toHaveBeenCalledWith(null);
  expect(owner).not.toHaveBeenCalled();
  expect(claimAudioInput(vi.fn())).toBeNull();
  session.cancel();
  release?.();
});
