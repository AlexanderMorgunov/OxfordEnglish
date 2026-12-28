import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Day } from '@/content/schema';
import { invalidateDataScope } from '@/features/account/dataScope';
import { installDictation, probeDictation, startDictation } from '@/features/vocab/dictation';
import { installDialogMock } from '@/test/dialog';
import { RoleCall } from './RoleCall';
import { useCallMedia } from './useCallMedia';
import { quietGaps } from './recording';
import { db } from '@/db/db';
import { resultsFromAttempts, roleCallId } from '@/features/progress/completion';
import { useSessionResults } from '@/features/progress/sessionResults';
import { telephoningFixture } from '@/test/telephoningFixture';

vi.mock('@/features/vocab/dictation', () => ({
  probeDictation: vi.fn(), startDictation: vi.fn(), installDictation: vi.fn(),
}));
vi.mock('@/shared/lib/audio', () => ({ stopClip: vi.fn(), cancelSpeech: vi.fn() }));

const lesson = telephoningFixture();
const clips: Clip[] = [];
class Clip {
  onended: (() => void) | null = null;
  onloadedmetadata: (() => void) | null = null;
  duration = 0;
  play = vi.fn(async () => {});
  pause = vi.fn();
  constructor(public src: string) { clips.push(this); }
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const finish = () => act(() => { clips.at(-1)?.onended?.(); });
async function open(data: unknown = lesson) {
  const section = Day.parse(data).sections.find(section => section.type === 'reading' && section.roleCall);
  if (section?.type !== 'reading' || !section.roleCall) throw new Error('Missing call');
  render(<RoleCall section={section} call={section.roleCall}/>);
  await act(async () => { click('Start call'); });
}
beforeEach(async () => {
  invalidateDataScope();
  await db.attempts.clear();
  installDialogMock();
  vi.useFakeTimers();
  vi.stubGlobal('Audio', Clip);
  vi.mocked(probeDictation).mockResolvedValue({ local: 'ready', system: true, install: false, native: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); clips.length = 0; });

test('does not cut off a longer advanced dialogue recording at the default timeout', () => {
  const { result } = renderHook(() => useCallMedia());
  const done = vi.fn();
  act(() => result.current.play('long-dialogue.mp3', done));
  const clip = clips.at(-1)!;
  clip.duration = 28;
  act(() => clip.onloadedmetadata?.());
  advance(21000);
  expect(done).not.toHaveBeenCalled();
  expect(clip.pause).not.toHaveBeenCalled();
  finish();
  expect(done).toHaveBeenCalledOnce();
  expect(result.current.silent).toBe(false);
});

test('verifies final words only, keeps the turn after a mismatch and separates skips', async () => {
  const responses = ['Hi Jo yes I am by the bags', "Hi Joe, yes I'm by the bikes"];
  vi.mocked(startDictation).mockImplementation(() => ({
    result: Promise.resolve(responses.shift()!), stop: vi.fn(), cancel: vi.fn(),
  }));
  await open();
  click('Answer');
  finish();
  expect(startDictation).not.toHaveBeenCalled();
  await act(async () => { click('Speak'); });
  expect(startDictation).toHaveBeenCalledWith('system', expect.any(Function), 'dictation', expect.any(Function));
  expect(screen.getByText('bags').tagName).toBe('MARK');
  expect(screen.getByText('bikes').tagName).toBe('MARK');
  advance(25000);
  await act(async () => { click('Speak again'); });
  advance(1000);
  finish();
  click('Skip without checking');
  finish();
  expect(screen.getByText(/Replies accepted · 1 \/ 2/)).toBeVisible();
  expect(screen.getByText('Skipped')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Call not passed' })).toBeVisible();
  expect(useSessionResults.getState().results[roleCallId('tel-01.d01.dialogue')]).toBeUndefined();
});

test('accepts the equivalent spoken reading of a number in exact-words mode', async () => {
  const day = Day.parse(lesson);
  const section = day.sections.find(section => section.type === 'reading' && section.roleCall);
  if (section?.type !== 'reading') throw new Error('Missing call');
  section.blocks[1]!.en = 'My number is 555 0144.';
  section.blocks[1]!.spokenReference = 'My number is five five five, zero one four four.';
  vi.mocked(startDictation).mockImplementation(() => ({
    result: Promise.resolve('My number is five five five zero one four four'),
    stop: vi.fn(), cancel: vi.fn(),
  }));
  await open(day);
  click('Answer'); finish();
  await act(async () => { click('Speak'); });
  advance(1000); finish();
  click('Skip without checking'); finish();
  expect(screen.getByText(/Replies accepted · 1 \/ 2/)).toBeVisible();
});

test('a full checked role earns durable credit after the conversation ends and a failed repeat keeps it', async () => {
  const responses = ["Hi Jo yes I'm by the bikes", "The ticket desk? OK, I'll come to you."];
  vi.mocked(startDictation).mockImplementation(() => ({
    result: Promise.resolve(responses.shift()!), stop: vi.fn(), cancel: vi.fn(),
  }));
  await open(); click('Answer'); finish();
  await act(async () => { click('Speak'); });
  advance(1000); finish();
  await act(async () => { click('Speak'); });
  advance(1000);
  const id = roleCallId('tel-01.d01.dialogue');
  expect(useSessionResults.getState().results[id]).toBeUndefined();
  vi.useRealTimers();
  finish();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Call passed' })).toBeVisible());
  const attempts = await db.attempts.where('exerciseId').equals(id).toArray();
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ correct: true, userAnswer: 'completed' });
  expect(useSessionResults.getState().results[id]?.solved).toBe(true);
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
  click('Continue lesson');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(scroll).not.toHaveBeenCalled();
  vi.useFakeTimers();
  click('Repeat call'); click('Answer'); finish();
  click('Skip without checking'); finish(); click('Skip without checking'); finish();
  expect(screen.getByRole('heading', { name: 'Repeat not completed' })).toBeVisible();
  click('Back to lesson');
  expect(screen.getByRole('button', { name: 'Repeat call' })).toBeVisible();
  act(() => {
    useSessionResults.getState().reset([id]);
    useSessionResults.getState().hydrate(resultsFromAttempts(attempts));
  });
  expect(screen.getByRole('button', { name: 'Repeat call' })).toBeVisible();
});

test('ending the conversation before its last turn does not count as a completed call', async () => {
  const responses = ["Hi Jo yes I'm by the bikes", "The ticket desk? OK, I'll come to you."];
  vi.mocked(startDictation).mockImplementation(() => ({
    result: Promise.resolve(responses.shift()!), stop: vi.fn(), cancel: vi.fn(),
  }));
  await open(); click('Answer'); finish();
  await act(async () => { click('Speak'); });
  advance(1000); finish();
  await act(async () => { click('Speak'); });
  advance(1000);
  click('End call'); click('End call');
  expect(screen.getByRole('heading', { name: 'Call not passed' })).toBeVisible();
  expect(useSessionResults.getState().results[roleCallId('tel-01.d01.dialogue')]).toBeUndefined();
});
test('swapping roles shows who to call inside the phone, including after returning to contacts', async () => {
  await open(); click('Answer'); finish();
  click('Skip without checking'); finish(); click('Skip without checking'); finish();
  click('Swap roles');
  const prompt = () => screen.getByRole('heading', { name: 'Call Eli' });
  expect(prompt().closest('.rc-display')).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ben' } });
  expect(prompt()).toBeVisible();
  click('Ben'); click(/Contacts/);
  expect(prompt()).toBeVisible();
  click('Eli');
  expect(screen.getByRole('button', { name: 'Call' })).toBeVisible();
});
test('an early service end lets the caller finish the same reply without a hint or automatic restart', async () => {
  const responses = ["Hi Eli it's Joe are you", 'at the hall'];
  vi.mocked(startDictation).mockImplementation(() => ({
    result: Promise.resolve(responses.shift()!), stop: vi.fn(), cancel: vi.fn(),
  }));
  await open(); click(/Outgoing/); click('Eli'); click('Call'); finish();
  await act(async () => { click('Speak'); });
  advance(25000);
  expect(startDictation).toHaveBeenCalledOnce();
  expect(screen.getByText("Hi Eli it's Joe are you")).toBeVisible();
  expect(screen.queryByText('Expected')).toBeNull();
  await act(async () => { click('Finish reply'); });
  expect(vi.mocked(startDictation).mock.calls[1]![3]!('at the hall')).toBe(true);
  expect(screen.getByText('Reply accepted')).toBeVisible();
  advance(1000); finish(); click('Skip without checking'); finish(); click('Skip without checking');
  expect(screen.getByText(/Unassisted/)).toBeVisible();
});
test('finishing an interrupted reply retains errors earlier in the transcript', async () => {
  const responses = ['hi Eli is Joe are you', 'at the hall'];
  vi.mocked(startDictation).mockImplementation(() => ({
    result: Promise.resolve(responses.shift()!), stop: vi.fn(), cancel: vi.fn(),
  }));
  await open(); click(/Outgoing/); click('Eli'); click('Call'); finish();
  await act(async () => { click('Speak'); });
  await act(async () => { click('Finish reply'); });
  expect(screen.getByText('Expected')).toBeVisible();
  expect(screen.getByText("It's").tagName).toBe('MARK');
  expect(screen.getByText('is')).toBeVisible();
  expect(screen.queryByText('Reply accepted')).toBeNull();
});
test('manual Done checks the submitted words even if the reply is short', async () => {
  let done!: (text: string) => void;
  vi.mocked(startDictation).mockImplementation((_, update) => {
    update({ phase: 'listening' });
    return { result: new Promise(resolve => { done = resolve; }), stop: () => done('Hi Jo'), cancel: vi.fn() };
  });
  await open(); click('Answer'); finish(); click('Speak');
  await act(async () => { click('Done'); });
  expect(screen.getByText('Expected')).toBeVisible();
  expect(screen.queryByText('Finish reply')).toBeNull();
});
test('retrying a failed continuation keeps the fragment and restarting discards it', async () => {
  const responses = ['Hi Jo', '', 'yes', "Hi Jo yes I'm by the bikes"];
  vi.mocked(startDictation).mockImplementation(() => {
    const text = responses.shift()!;
    return { result: text ? Promise.resolve(text) : Promise.reject(new Error()), stop: vi.fn(), cancel: vi.fn() };
  });
  await open(); click('Answer'); finish();
  await act(async () => { click('Speak'); });
  await act(async () => { click('Finish reply'); });
  await act(async () => { click('Try again'); });
  expect(screen.getByText('Hi Jo yes')).toBeVisible();
  await act(async () => { click('Start reply over'); });
  expect(screen.getByText('Reply accepted')).toBeVisible();
});
test('hint suspends the timer, reminder waits for playback, call resumes on the same line', async () => {
  await open(); click('Answer'); finish();
  click('Hint'); advance(30000);
  expect(screen.getByText(/by the bikes/)).toBeVisible();
  click('Hide'); advance(8000);
  expect(clips.at(-1)?.src).toContain('caller-wait');
  advance(11000); expect(screen.getByText('Hello? Are you there?')).toBeVisible();
  finish(); advance(10000);
  expect(clips.at(-1)?.src).toContain('callback');
  click('Resume call'); click('Hint');
  expect(screen.getByText(/by the bikes/)).toBeVisible();
});
test('system service starts only after Speak and cancellation protects the next account', async () => {
  vi.mocked(probeDictation).mockResolvedValue({ local: 'unavailable', system: true, install: false, native: false });
  const cancel = vi.fn();
  let done!: (value: string) => void;
  vi.mocked(startDictation).mockReturnValue({ result: new Promise(resolve => { done = resolve; }), cancel, stop: vi.fn() });
  await open(); click(/Outgoing/); click('Eli'); click('Call'); finish();
  expect(startDictation).not.toHaveBeenCalled();
  expect(screen.getByText(/may send your voice/i)).toBeVisible();
  click('Speak');
  expect(startDictation).toHaveBeenCalledWith('system', expect.any(Function), 'dictation', expect.any(Function));
  const matches = vi.mocked(startDictation).mock.calls[0]![3]!;
  expect(matches("hi Eli it's Joe are you at the hall")).toBe(true);
  expect(matches("hi Eli it's Joe are you at the home")).toBe(false);
  act(() => invalidateDataScope());
  expect(cancel).toHaveBeenCalledOnce();
  await act(async () => done("Hi Eli it's Jo are you at the hall"));
  advance(30000);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(clips.at(-1)?.src).toContain('dial');
});
test('call data requires two alternating speakers and a reachable receiver', () => {
  const invalid = structuredClone(lesson);
  const invalidCall = invalid.sections.find(section => section.type === 'reading' && section.roleCall);
  if (invalidCall?.type !== 'reading' || !invalidCall.roleCall) throw new Error('Missing fixture');
  invalidCall.roleCall.contacts = [];
  expect(Day.safeParse(invalid).success).toBe(false);
  const missing = structuredClone(lesson);
  const missingCall = missing.sections.find(section => section.type === 'reading' && section.roleCall);
  if (missingCall?.type !== 'reading') throw new Error('Missing fixture');
  delete missingCall.blocks[2]!.audio;
  expect(Day.safeParse(missing).success).toBe(false);
});
test('short speech model is installed explicitly and stays local', async () => {
  let installed = false;
  vi.mocked(probeDictation).mockImplementation(async (_, quality) => ({
    local: quality === 'command' ? installed ? 'ready' : 'downloadable' : 'unavailable',
    native: false, install: true, system: true,
  }));
  vi.mocked(installDictation).mockImplementation(async () => { installed = true; });
  vi.mocked(startDictation).mockReturnValue({ result: new Promise(() => {}), stop: vi.fn(), cancel: vi.fn() });
  await open(); click('Answer'); finish();
  click('Settings');
  expect(screen.getByLabelText('System service')).toBeChecked();
  fireEvent.click(screen.getByLabelText('On device'));
  expect(installDictation).not.toHaveBeenCalled();
  await act(async () => { click('Download English'); });
  expect(installDictation).toHaveBeenCalledWith(expect.any(AbortSignal), 'command');
  click('Continue'); click('Speak');
  expect(startDictation).toHaveBeenCalledWith('local', expect.any(Function), 'command', expect.any(Function));
});
test('uses local recognition when there is no system service', async () => {
  vi.mocked(probeDictation).mockResolvedValue({ local: 'ready', system: false, install: false, native: true });
  vi.mocked(startDictation).mockReturnValue({ result: new Promise(() => {}), stop: vi.fn(), cancel: vi.fn() });
  await open(); click('Answer'); finish(); click('Speak');
  expect(startDictation).toHaveBeenCalledWith('local', expect.any(Function), 'dictation', expect.any(Function));
});
test('quiet intervals exclude leading and trailing silence and require signal', () => {
  const silence = Array(16).fill(0);
  expect(quietGaps(silence)).toBeUndefined();
  expect(quietGaps([...silence, .8, ...silence, .7, 0, .5, ...silence])).toBe(1);
});
