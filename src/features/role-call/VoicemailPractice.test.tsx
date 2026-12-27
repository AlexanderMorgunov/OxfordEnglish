import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { VoicemailSpec } from '@/content/schema';
import type { Take } from './recording';
import { VoicemailPractice } from './VoicemailPractice';

const mocks = vi.hoisted(() => ({
  play: vi.fn(),
  cancelMedia: vi.fn(),
  record: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock('./useCallMedia', () => ({
  useCallMedia: () => ({ play: mocks.play, cancel: mocks.cancelMedia, silent: false }),
}));
vi.mock('./recording', () => ({ recordTake: mocks.record }));

const media = { src: 'media/audio/voicemail.mp3', license: { type: 'original' as const } };
const spec: VoicemailSpec = {
  greeting: media,
  greetingText: { en: 'Please leave your message after the tone.' },
  checklist: [{ en: 'Your name' }, { en: 'Callback number' }],
  sample: media,
  sampleText: { en: 'Hello, this is Alex.' },
};

let started: () => void;
let finish: (take: Take | null) => void;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.record.mockImplementation((onStart: () => void, onFinish: (take: Take | null) => void) => {
    started = onStart;
    finish = onFinish;
    return { stop: mocks.stop, cancel: mocks.cancel };
  });
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:voicemail'),
    revokeObjectURL: vi.fn(),
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function open() {
  return render(<VoicemailPractice spec={spec} brief={{ en: 'Leave Morgan a message.' }} />);
}

function hearGreeting() {
  fireEvent.click(screen.getByRole('button', { name: 'Play greeting' }));
  act(() => mocks.play.mock.calls.at(-1)?.[1]?.());
}

test('plays the greeting before recording and allows replay of a local message', () => {
  open();
  expect(screen.getByRole('button', { name: 'Record message' })).toBeDisabled();
  hearGreeting();
  fireEvent.click(screen.getByRole('button', { name: 'Record message' }));
  act(() => started());
  expect(screen.getByRole('button', { name: 'Play greeting' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
  expect(mocks.stop).toHaveBeenCalledOnce();
  act(() => finish({ blob: new Blob(['local message']), seconds: 5 }));
  expect(screen.getByRole('status')).toHaveTextContent('Message recorded');
  fireEvent.click(screen.getByRole('button', { name: 'Play my message' }));
  expect(mocks.play).toHaveBeenLastCalledWith('blob:voicemail', undefined, 0, 35000);
  expect(screen.getByRole('button', { name: 'Record again' })).toBeEnabled();
});

test('recovers from denied microphone access and cancels pending capture on navigation', () => {
  const view = open();
  hearGreeting();
  fireEvent.click(screen.getByRole('button', { name: 'Record message' }));
  act(() => finish(null));
  expect(screen.getByRole('status')).toHaveTextContent('Cannot record');
  expect(screen.getByRole('button', { name: 'Record message' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Record message' }));
  view.unmount();
  expect(mocks.cancel).toHaveBeenCalledOnce();
});
