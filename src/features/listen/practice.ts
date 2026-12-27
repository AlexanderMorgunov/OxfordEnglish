import { create } from 'zustand';
import type { ListeningSection } from '@/content/schema';
import { compareReply } from '@/features/role-call/compare';
import { dictationCorrect } from './cues';

export type Cue = NonNullable<ListeningSection['transcript']>[number];
export type Intensity = 'free' | 'written' | 'intensive';

const key = (course: string) => 'dayenglish.dictation.mode.v1:' + course;
function read(course: string): Intensity {
  try {
    const value = localStorage.getItem(key(course));
    if (value === 'written' || value === 'intensive') return value;
  } catch {
    /* Storage may be disabled. */
  }
  return 'free';
}

const useChoices = create<Map<string, Intensity>>(() => new Map());
export function useIntensity(course: string) {
  const mode = useChoices((choices) => choices.get(course) ?? read(course));
  function change(value: Intensity) {
    useChoices.setState(
      (previous) => new Map(previous).set(course, value),
      true
    );
    try {
      localStorage.setItem(key(course), value);
    } catch {
      /* Keep the in-memory choice. */
    }
  }
  return [mode, change] as const;
}

export type ResponseState = {
  typed: string;
  written: boolean;
  spoken: boolean;
  voice?: { text: string; checked: boolean };
  revealed: boolean;
  mistake?: string;
};

export function blankResponse(): ResponseState {
  return { typed: '', written: false, spoken: false, revealed: false };
}
export function complete(row: ResponseState, mode: Intensity) {
  if (mode === 'intensive') return row.written && row.spoken;
  if (mode === 'free' && row.voice) return row.voice.checked;
  return row.written;
}
export function inputValue(row: ResponseState, mode: Intensity) {
  return mode === 'free' && row.voice ? row.voice.text : row.typed;
}
export function edit(
  row: ResponseState,
  mode: Intensity,
  text: string
): ResponseState {
  if (mode === 'free' && row.voice)
    return { ...row, voice: { text, checked: false }, mistake: undefined };
  return {
    ...row,
    typed: text,
    written: false,
    spoken: false,
    mistake: undefined,
  };
}

export function matchesSpeech(text: string, expected: string) {
  return (
    dictationCorrect(expected, text) ||
    compareReply(text, expected).distance === 0
  );
}

export function checkDraft(
  row: ResponseState,
  mode: Intensity,
  expected: string
): ResponseState {
  // Keyboard edits to a dictated draft never complete an independent writing task.
  if (mode === 'free' && row.voice) {
    return matchesSpeech(row.voice.text, expected)
      ? { ...row, voice: { ...row.voice, checked: true }, mistake: undefined }
      : { ...row, mistake: row.voice.text };
  }
  return dictationCorrect(expected, row.typed)
    ? { ...row, written: true, mistake: undefined }
    : { ...row, mistake: row.typed };
}
