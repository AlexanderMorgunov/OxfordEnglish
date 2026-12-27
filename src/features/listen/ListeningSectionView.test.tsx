import 'fake-indexeddb/auto';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { invalidateDataScope } from '@/features/account/dataScope';
import type { ListeningSection } from '@/content/schema';
import { probeDictation, startDictation } from '@/features/vocab/dictation';
import { DictationError } from '@/features/vocab/dictation-types';
import { resumeExclusive } from '@/shared/lib/audio';
import { installDialogMock } from '@/test/dialog';
import { ListeningSectionView } from './ListeningSectionView';

vi.mock('@/features/vocab/dictation', () => ({
  probeDictation: vi.fn(),
  startDictation: vi.fn(),
}));
vi.mock('@/shared/lib/audio', () => ({ resumeExclusive: vi.fn() }));
const words = "Hi, Eli. It's Jo. Are you at the hall?";
const section: ListeningSection = {
  id: 'phone',
  type: 'listening',
  title: { en: 'Call' },
  exercises: [],
  audio: {
    src: 'media/audio/phone.mp3',
    license: { type: 'original', attribution: 'Test' },
  },
  transcript: [{ start: 1, end: 3, en: words }],
};
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const choose = (name: string) =>
  fireEvent.click(screen.getByRole('radio', { name }));
const type = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const speak = async (name = 'Dictate phrase 1') =>
  act(async () => {
    click(name);
  });
function answers(...texts: string[]) {
  vi.mocked(startDictation).mockImplementation((_, update) => {
    update({ phase: 'listening' });
    return {
      result: Promise.resolve(texts.shift()!),
      cancel: vi.fn(),
      stop: vi.fn(),
    };
  });
}
let seq = 0;
async function open(courseId = 'test-' + ++seq) {
  const view = render(
    <ListeningSectionView section={section} courseId={courseId} />
  );
  const audio = view.container.querySelector('audio')!;
  expect(screen.queryByRole('button', { name: 'dictation' })).toBeNull();
  fireEvent.play(audio);
  await act(async () => {
    click('dictation');
  });
  return { ...view, audio };
}
beforeEach(() => {
  installDialogMock();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.mocked(probeDictation).mockResolvedValue({
    local: 'ready',
    system: true,
    install: false,
    native: false,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
});

test('places an optional phrase guide between the listening player and its questions', () => {
  const { container } = render(
    <ListeningSectionView
      section={{ ...section, exercises: [{
        type: 'choice', id: 'phone.order', instruction: { en: 'Choose the answer.' },
        prompt: 'Why does Jo call?', options: ['To find Eli.', 'To buy a ticket.'],
        correctIndex: 0, tags: ['listening.gist'],
      }] }}
      courseId="phone-guide-test"
      beforeExercises={<section aria-label="Useful phrases">Useful phrases</section>}
    />,
    { wrapper: MemoryRouter }
  );
  const player = container.querySelector('.listen-player')!;
  const guide = screen.getByRole('region', { name: 'Useful phrases' });
  const heading = screen.getByRole('heading', { name: 'Listening exercises' });
  const question = screen.getByText('Why does Jo call?');
  expect(player.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(guide.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(heading.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('plays one transcript cue and keeps a typed answer through view and mode changes', async () => {
  const { audio } = await open();
  expect(audio.preload).toBe('auto');
  type('my draft');
  click('show transcript');
  click(/Hi, Eli/);
  expect(resumeExclusive).toHaveBeenCalledWith(audio, 1);
  expect(audio.currentTime).toBe(1);
  audio.currentTime = 3.05;
  fireEvent.timeUpdate(audio);
  expect(audio.pause).toHaveBeenCalled();
  click('dictation');
  expect(screen.queryByRole('textbox')).toBeNull();
  click('dictation');
  choose('Written');
  expect(screen.getByRole('textbox')).toHaveValue('my draft');
  expect(screen.queryByRole('button', { name: 'Dictate phrase 1' })).toBeNull();
  expect(startDictation).not.toHaveBeenCalled();
});
test('a voice draft needs confirmation and cannot earn written or intensive credit', async () => {
  answers("Hi Eli it's Joe are you at the hall", words);
  await open();
  type('my text');
  await speak();
  expect(startDictation).toHaveBeenCalledWith(
    'system',
    expect.any(Function),
    'dictation',
    expect.any(Function)
  );
  click('Keep my text');
  expect(screen.getByRole('textbox')).toHaveValue('my text');
  await speak();
  click('Replace');
  type("Hi Eli it's Joe are you at the hall");
  click('Run check');
  expect(screen.getByText('Dictation complete')).toBeVisible();
  choose('Intensive');
  expect(screen.getByRole('textbox')).toHaveValue('my text');
  expect(screen.queryByText('Dictation complete')).toBeNull();
});
test('intensive keeps written success on error, checks final words and resumes a fragment', async () => {
  answers(
    "Hi Eli it's Joe are you at the home",
    "Hi Eli it's Jo are you",
    'at the hall'
  );
  vi.mocked(startDictation).mockImplementationOnce(() => ({
    result: Promise.reject(new DictationError('permission')),
    cancel: vi.fn(),
    stop: vi.fn(),
  }));
  await open();
  choose('Intensive');
  type(words);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  expect(startDictation).not.toHaveBeenCalled();
  await speak('Speak');
  expect(screen.getByRole('alert')).toHaveTextContent('microphone');
  await speak('Try again');
  expect(screen.queryByText('Dictation complete')).toBeNull();
  await speak('Try again');
  await speak('Finish reply');
  expect(screen.getByText('Dictation complete')).toBeVisible();
  expect(vi.mocked(startDictation).mock.calls.at(-1)![3]!('at the hall')).toBe(
    true
  );
  click('Start again');
  click('Reset answers');
  expect(screen.getByRole('textbox')).toHaveValue('');
});
test('a new account or mode cancels pending input and discards late answers', async () => {
  const cancel = vi.fn();
  let done!: (text: string) => void;
  vi.mocked(startDictation).mockImplementation(() => ({
    result: new Promise((resolve) => {
      done = resolve;
    }),
    cancel,
    stop: vi.fn(),
  }));
  await open();
  type('private');
  await speak();
  choose('Written');
  await act(async () => done(words));
  choose('Free');
  expect(screen.getByRole('textbox')).toHaveValue('private');
  await speak();
  await act(async () => {
    invalidateDataScope();
    done(words);
  });
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(screen.queryByDisplayValue('private')).toBeNull();
});
test('course choice persists independently, answers stay in the current exercise', async () => {
  const a = await open('course-a');
  choose('Intensive');
  type('unsaved');
  a.unmount();
  const b = await open('course-b');
  expect(screen.getByRole('radio', { name: 'Free' })).toBeChecked();
  b.unmount();
  await open('course-a');
  expect(screen.getByRole('radio', { name: 'Intensive' })).toBeChecked();
  expect(screen.getByRole('textbox')).toHaveValue('');
});
test('no speech provider still allows writing and never gives a spoken pass', async () => {
  vi.mocked(probeDictation).mockResolvedValue({
    local: 'unavailable',
    system: false,
    native: false,
    install: false,
  });
  await open();
  expect(
    screen.getByRole('button', { name: 'Dictate phrase 1' })
  ).toBeDisabled();
  type(words);
  click('Run check');
  expect(screen.getByText('Dictation complete')).toBeVisible();
  choose('Intensive');
  expect(screen.getByRole('button', { name: 'Speak' })).toBeDisabled();
  expect(screen.queryByText('Dictation complete')).toBeNull();
  expect(startDictation).not.toHaveBeenCalled();
});
test('the last confirmed phrase is editable after both forms of practice', async () => {
  answers(words, words);
  await open();
  await speak();
  click('Run check');
  choose('Intensive');
  type(words);
  click('Run check');
  await speak('Speak');
  choose('Free');
  click('Edit');
  expect(screen.getByRole('textbox')).toHaveValue(words);
  type('changed voice');
  choose('Intensive');
  expect(screen.getByText('Dictation complete')).toBeVisible();
  click('Edit');
  type('new draft');
  choose('Free');
  expect(screen.getByRole('textbox')).toHaveValue('changed voice');
  click('Restore typed text');
  expect(screen.getByRole('textbox')).toHaveValue('new draft');
});
test('manual stop checks only final input, and collapse invalidates late previews', async () => {
  const cancel = vi.fn();
  let finish!: (text: string) => void;
  vi.mocked(startDictation).mockImplementation((_, update) => {
    update({ phase: 'listening', preview: words });
    const result = new Promise<string>((resolve) => {
      finish = resolve;
    });
    return { result, cancel, stop: () => finish('Hi Eli') };
  });
  await open();
  await speak();
  await speak('Done');
  expect(screen.getByRole('textbox')).toHaveValue('Hi Eli');
  await speak();
  const update = vi.mocked(startDictation).mock.calls.at(-1)![1];
  click('dictation');
  expect(cancel).toHaveBeenCalledOnce();
  await act(async () => {
    update({ preview: 'late', phase: 'listening' });
    finish('late');
  });
  click('dictation');
  expect(screen.queryByText('late')).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('Hi Eli');
});
