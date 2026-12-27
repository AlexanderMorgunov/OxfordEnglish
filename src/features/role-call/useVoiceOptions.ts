import { useCallback, useEffect, useRef, useState } from 'react';
import { installDictation, probeDictation } from '@/features/vocab/dictation';
import type { DictationCapability, DictationMode, SpeechQuality } from '@/features/vocab/dictation-types';

export function useVoiceOptions() {
  const [cap, setCap] = useState<DictationCapability>();
  const [choice, select] = useState<DictationMode>();
  const mode = choice ?? (cap?.system ? 'system' : 'local');
  const [quality, setQuality] = useState<SpeechQuality>('dictation');
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const check = useCallback(async (install?: SpeechQuality) => {
    controller.current?.abort();
    const work = new AbortController();
    controller.current = work;
    setBusy(true);
    setFailed(false);
    try {
      if (install) await installDictation(work.signal, install);
      if (work.signal.aborted) return;
      const result = await probeDictation(work.signal);
      if (work.signal.aborted) return;
      // Some browsers only offer an on-device model for short utterances.
      const short = !result.native && result.system && result.local === 'unavailable'
        ? await probeDictation(work.signal, 'command') : null;
      if (work.signal.aborted) return;
      setQuality(short ? 'command' : 'dictation');
      setCap(short ?? result);
    } catch {
      if (!work.signal.aborted) setFailed(true);
    } finally {
      if (!work.signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void check();
    return () => controller.current?.abort();
  }, [check]);
  const local = cap?.local === 'ready' || cap?.local === 'unknown';
  return { cap, mode, quality: mode === 'local' ? quality : 'dictation' as const,
    select, check, install: () => check(quality), busy, failed, ready: !busy && (mode === 'local' ? local : !!cap?.system) };
}
