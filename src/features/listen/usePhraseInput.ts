import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { startDictation } from '@/features/vocab/dictation';
import { dictationError } from '@/features/vocab/dictation-types';
import type {
  DictationError,
  DictationPhase,
  DictationSession,
} from '@/features/vocab/dictation-types';
import { compareReply } from '@/features/role-call/compare';
import { useVoiceOptions } from '@/features/role-call/useVoiceOptions';
import { inputValue, matchesSpeech } from './practice';
import type { Cue, Intensity, ResponseState } from './practice';

type Prompt =
  | { kind: 'recording'; phase: DictationPhase; text: string }
  | { kind: 'partial' | 'replace'; text: string }
  | { kind: 'error'; code: DictationError['code']; prefix: string };
type Attempt = { index: number; prompt: Prompt };
type Active = { session: DictationSession; manual: boolean };

export function usePhraseInput(visible: boolean, mode: Intensity) {
  const voice = useVoiceOptions();
  const [attempt, setAttempt] = useState<Attempt>();
  const active = useRef<Active | null>(null);
  const generation = useRef(0);
  const cancel = useCallback(() => {
    generation.current++;
    const task = active.current;
    active.current = null;
    task?.session.cancel();
    setAttempt(undefined);
  }, []);
  useLayoutEffect(() => cancel, [cancel, visible, mode, voice.mode]);

  function stop() {
    if (!active.current) return;
    active.current.manual = true;
    active.current.session.stop();
  }

  function listen(
    index: number,
    cue: Cue,
    row: ResponseState,
    accept: (text: string) => void,
    prefix = ''
  ) {
    if (!voice.ready || !visible || mode === 'written') return;
    cancel();
    const attemptId = generation.current;
    const show = (prompt: Prompt) => setAttempt({ index, prompt });
    const join = (text: string) =>
      prefix ? (prefix + ' ' + text).trim() : text;
    let phase: DictationPhase = 'starting';
    let preview = prefix;
    show({ kind: 'recording', phase, text: preview });
    const session = startDictation(
      voice.mode,
      (update) => {
        if (attemptId !== generation.current) return;
        phase = update.phase ?? phase;
        if (update.preview !== undefined) preview = join(update.preview);
        show({ kind: 'recording', phase, text: preview });
      },
      voice.quality,
      (text) => matchesSpeech(join(text), cue.en)
    );
    const task = { session, manual: false };
    active.current = task;
    void session.result.then(
      (result) => {
        if (active.current !== task) return;
        generation.current++;
        active.current = null;
        const text = join(result);
        if (
          !task.manual &&
          !matchesSpeech(text, cue.en) &&
          compareReply(text, cue.en).cutShort
        ) {
          show({ kind: 'partial', text });
        } else if (
          mode === 'free' &&
          inputValue(row, mode).trim() &&
          inputValue(row, mode) !== text
        ) {
          show({ kind: 'replace', text });
        } else {
          setAttempt(undefined);
          accept(text);
        }
      },
      (reason) => {
        if (active.current !== task) return;
        generation.current++;
        active.current = null;
        const { code } = dictationError(reason);
        if (code === 'canceled') setAttempt(undefined);
        else show({ kind: 'error', code, prefix });
      }
    );
  }
  return { voice, attempt, listen, stop, cancel };
}
