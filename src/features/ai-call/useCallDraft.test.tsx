import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useCallDraft } from './useCallDraft';
import type { DictationUpdate } from '@/features/vocab/dictation-types';

const captures = vi.hoisted(() => [] as { update: (update: DictationUpdate) => void; resolve: (text: string) => void; stop: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> }[]);
vi.mock('@/features/vocab/dictation', () => ({ startDictation: (_mode: string, update: (update: DictationUpdate) => void) => {
  let resolve!: (text: string) => void;
  const result = new Promise<string>(done => { resolve = done; });
  const capture = { update, resolve, stop: vi.fn(), cancel: vi.fn() };
  captures.push(capture);
  return { result, stop: capture.stop, cancel: capture.cancel };
} }));

beforeEach(() => { captures.length = 0; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

test('clearing a recognized draft also invalidates late microphone callbacks', async () => {
  const { result } = renderHook(useCallDraft);
  act(() => result.current.start());
  act(() => captures[0]!.update({ preview: 'Hi Ben' }));
  expect(result.current.text).toBe('Hi Ben');
  act(() => result.current.clear());
  expect(captures[0]!.cancel).toHaveBeenCalled();
  await act(async () => { captures[0]!.update({ preview: 'late text' }); captures[0]!.resolve('late text'); });
  expect(result.current.text).toBe('');
  expect(result.current.recording).toBe(false);
  act(() => result.current.start());
  act(() => captures[1]!.update({ preview: 'New answer' }));
  expect(result.current.text).toBe('New answer');
});

test('a browser recognition pause continues the same draft until explicit stop', async () => {
  const { result } = renderHook(useCallDraft);
  act(() => result.current.start());
  await act(async () => { captures[0]!.resolve('How did'); });
  expect(result.current.recording).toBe(true);
  act(() => { vi.advanceTimersByTime(250); });
  act(() => captures[1]!.update({ preview: 'the interview go' }));
  expect(result.current.text).toBe('How did the interview go');
  act(() => result.current.stop());
  expect(captures[1]!.stop).toHaveBeenCalled();
  await act(async () => { captures[1]!.resolve('the interview go'); });
  expect(result.current.recording).toBe(false);
  expect(result.current.text).toBe('How did the interview go');
  act(() => { vi.advanceTimersByTime(500); });
  expect(captures).toHaveLength(2);
});
