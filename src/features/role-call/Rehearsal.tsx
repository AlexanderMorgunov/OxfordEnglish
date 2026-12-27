import { useEffect, useRef, useState } from 'react';
import { useUiLang } from '@/features/i18n/uiLang';
import { recordTake } from './recording';
import type { Take } from './recording';
import { useCallMedia } from './useCallMedia';

export function Rehearsal({ text, sample, back }: { text: string; sample: string; back: () => void }) {
  const ru = useUiLang(s => s.lang) === 'ru';
  const media = useCallMedia();
  const task = useRef<ReturnType<typeof recordTake> | null>(null);
  const [phase, setPhase] = useState<'ready' | 'pending' | 'recording' | 'error'>('ready');
  const [take, setTake] = useState<Take>();
  const [url, setUrl] = useState('');
  const [duration, setDuration] = useState<number>();
  useEffect(() => () => task.current?.cancel(), []);
  useEffect(() => {
    const clip = new Audio();
    clip.preload = 'metadata';
    clip.onloadedmetadata = () => {
      if (Number.isFinite(clip.duration)) setDuration(clip.duration);
    };
    clip.src = sample;
    return () => { clip.onloadedmetadata = null; clip.removeAttribute('src'); clip.load(); };
  }, [sample]);
  useEffect(() => {
    if (!take) return;
    const src = URL.createObjectURL(take.blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [take]);
  function record() {
    media.cancel();
    setPhase('pending');
    setTake(undefined);
    setUrl('');
    task.current = recordTake(() => setPhase('recording'), result => {
      task.current = null;
      setPhase(result ? 'ready' : 'error');
      setTake(result ?? undefined);
    });
  }
  return <>
    <h3>{ru ? 'Сравните на слух' : 'Compare by ear'}</h3>
    <p lang="en">{text}</p>
    <p className="rc-note">{ru ? 'Отдельная запись до 30 секунд. Остаётся на устройстве и удаляется при выходе из сравнения.' : 'Separate take, up to 30 seconds. Stays on this device and is discarded when you leave this screen.'}</p>
    {phase === 'pending' ? <p role="status">{ru ? 'Подключаем микрофон…' : 'Connecting microphone…'}</p>
      : phase === 'recording' ? <button className="rc-primary" onClick={() => task.current?.stop()}>{ru ? 'Завершить запись' : 'Stop recording'}</button>
      : <>
        {phase === 'error' && <p role="alert">{ru ? 'Запись недоступна. Проверьте доступ к микрофону.' : 'Cannot record. Check microphone access.'}</p>}
        <button className="rc-secondary" onClick={() => media.play(sample)}>{ru ? 'Слушать образец' : 'Play example'}
          {duration && <small aria-hidden="true">{duration.toFixed(1)} {ru ? 'с' : 's'}</small>}
        </button>
        {take && url && <>
          <button className="rc-primary" onClick={() => media.play(url)}>{ru ? 'Слушать себя' : 'Play my take'}</button>
          <p className="rc-note" role="status">{ru ? 'Ваша запись ' : 'Your take '}{take.seconds.toFixed(1)} {ru ? 'с' : 's'} · {take.gaps === undefined
            ? ru ? 'Недостаточно сигнала для анализа пауз' : 'Too little signal to detect pauses'
            : (ru ? 'Пауз от 0,6 с (примерно) ' : 'Estimated pauses over 0.6 s ') + take.gaps}</p>
        </>}
        {media.silent && <p role="alert">{ru ? 'Не удалось воспроизвести запись' : 'Playback failed'}</p>}
        <button className="rc-secondary" onClick={record}>{take ? ru ? 'Перезаписать' : 'Record again' : ru ? 'Записать себя' : 'Record myself'}</button>
      </>}
    <button onClick={back}>{ru ? 'К звонку' : 'Back to call'}</button>
  </>;
}
