import { useCallback, useEffect, useRef, useState } from 'react';
import { startDictation } from '@/features/vocab/dictation';
import { dictationError, type DictationSession } from '@/features/vocab/dictation-types';
import type { CallSource } from './api';

const joined = (before: string, segment: string) => [before.trim(), segment.trim()].filter(Boolean).join(' ').slice(0, 320);

export function useCallDraft() {
  const [text, setText] = useState('');
  const [source, setSource] = useState<CallSource>('text');
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState('');
  const session = useRef<DictationSession | null>(null);
  const listening = useRef(false);
  const epoch = useRef(0);
  const deadline = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restart = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const cancel = useCallback(() => {
    epoch.current++;
    listening.current = false;
    clearTimeout(deadline.current);
    clearTimeout(restart.current);
    session.current?.cancel();
    session.current = null;
    setRecording(false);
  }, []);

  const clear = useCallback(() => {
    cancel(); setText(''); setSource('text'); setNotice('');
  }, [cancel]);

  useEffect(() => {
    const hidden = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', cancel);
    return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', cancel); cancel(); };
  }, [cancel]);

  function stop() {
    listening.current = false;
    clearTimeout(restart.current);
    clearTimeout(deadline.current);
    if (session.current) session.current.stop();
    else { setRecording(false); setNotice(''); }
  }

  function start() {
    if (recording) return;
    const run = ++epoch.current;
    listening.current = true;
    setRecording(true); setSource('voice'); setNotice('Подключаем микрофон…');
    deadline.current = setTimeout(stop, 120_000);
    const valid = () => epoch.current === run;
    const next = (committed: string) => {
      if (!valid() || !listening.current) return;
      let preview = '';
      const capture = startDictation('system', update => {
        if (!valid()) return;
        if (update.phase === 'listening') setNotice('Говорите в своём темпе.');
        if (update.preview !== undefined) { preview = update.preview; setText(joined(committed, preview)); }
      }, 'dictation', () => false);
      session.current = capture;
      const finish = (segment: string, retry: boolean, message = '') => {
        if (!valid() || session.current !== capture) return;
        session.current = null;
        const result = joined(committed, segment);
        setText(result);
        if (listening.current && retry && result.length < 320) {
          setNotice('Пауза. Продолжаем слушать…');
          restart.current = setTimeout(() => next(result), 250);
        } else {
          listening.current = false; clearTimeout(deadline.current);
          setRecording(false); setNotice(message);
        }
      };
      void capture.result.then(segment => finish(segment, true), reason => {
        const code = dictationError(reason).code;
        finish(preview, code === 'empty', code === 'canceled' ? '' : code === 'empty' ? '' : 'Не удалось продолжить запись. Проверьте микрофон или введите текст.');
      });
    };
    next(text);
  }

  function edit(value: string) { setText(value); setSource('text'); setNotice(''); }
  return { text, source, recording, notice, start, stop, clear, edit, cancel };
}
