import { useCallback, useEffect, useRef, useState } from 'react';
import { cancelSpeech, stopClip } from '@/shared/lib/audio';
import { cancelAudioInput } from '@/shared/lib/audio-input';
import { startDictation } from '@/features/vocab/dictation';
import { dictationError } from '@/features/vocab/dictation-types';
import type { DictationError, DictationMode, DictationUpdate, SpeechQuality } from '@/features/vocab/dictation-types';

export function useCallMedia() {
  const active = useRef<(() => void) | null>(null);
  const stopInput = useRef<(() => void) | null>(null);
  const [silent, setSilent] = useState(false);
  const cancel = useCallback(() => {
    const task = active.current;
    active.current = null;
    stopInput.current = null;
    task?.();
  }, []);
  useEffect(() => cancel, [cancel]);

  const delay = useCallback((ms: number, next: () => void) => {
    cancel();
    const timer = setTimeout(() => {
      if (active.current !== clear) return;
      active.current = null;
      next();
    }, ms);
    const clear = () => clearTimeout(timer);
    active.current = clear;
  }, [cancel]);

  const play = useCallback((src: string, done?: () => void, fallbackMs = 0, timeoutMs = 20000) => {
    cancel();
    stopClip();
    cancelSpeech();
    cancelAudioInput();
    const audio = new Audio(src);
    let guard = setTimeout(() => finish(true), timeoutMs);
    const allowFullDuration = () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      clearTimeout(guard);
      guard = setTimeout(() => finish(true), Math.max(timeoutMs, Math.ceil(audio.duration * 1000) + 5000));
    };
    const clear = () => {
      clearTimeout(guard);
      audio.onloadedmetadata = null;
      audio.onended = audio.onerror = null;
      audio.pause();
    };
    const finish = (failed: boolean) => {
      if (active.current !== clear) return;
      cancel();
      setSilent(failed);
      if (failed && done && fallbackMs) delay(fallbackMs, done);
      else done?.();
    };
    active.current = clear;
    audio.onloadedmetadata = allowFullDuration;
    audio.onended = () => finish(false);
    audio.onerror = () => finish(true);
    void audio.play().catch(() => finish(true));
  }, [cancel, delay]);

  function dictate(mode: DictationMode, quality: SpeechQuality, matches: (text: string) => boolean, update: (state: DictationUpdate) => void,
    result: (text: string) => void, error: (code: DictationError['code']) => void) {
    cancel();
    const session = startDictation(mode, update, quality, matches);
    active.current = session.cancel;
    stopInput.current = session.stop;
    const complete = () => {
      if (active.current !== session.cancel) return false;
      active.current = null;
      stopInput.current = null;
      return true;
    };
    void session.result.then(
      text => { if (complete()) result(text); },
      reason => { if (complete()) error(dictationError(reason).code); },
    );
  }

  return { silent, cancel, delay, play, dictate, stop: () => stopInput.current?.() };
}
