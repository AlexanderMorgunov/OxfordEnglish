import { useEffect, useRef, useState } from 'react';
import type { LocalizedText, VoicemailSpec } from '@/content/schema';
import { usePackMediaUrl } from '@/content/media-base';
import { tr, useUiLang } from '@/features/i18n/uiLang';
import { Button } from '@/shared/ui';
import { recordTake, type Take } from './recording';
import { useCallMedia } from './useCallMedia';

type Phase = 'idle' | 'greeting' | 'ready' | 'pending' | 'recording' | 'recorded' | 'error';

export function VoicemailPractice({ spec, brief }: { spec: VoicemailSpec; brief: LocalizedText }) {
  const lang = useUiLang(s => s.lang);
  const ru = lang === 'ru';
  const mediaUrl = usePackMediaUrl();
  const media = useCallMedia();
  const task = useRef<ReturnType<typeof recordTake> | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [take, setTake] = useState<Take>();
  const [takeUrl, setTakeUrl] = useState('');
  const [draft, setDraft] = useState('');
  const recording = phase === 'recording';
  const busy = phase === 'greeting' || phase === 'pending' || recording;
  const status: Record<Phase, [string, string]> = {
    idle: ['Прослушайте приветствие и сигнал', 'Listen to the greeting and tone'],
    greeting: ['Воспроизводится приветствие…', 'Playing the greeting…'],
    ready: ['Можно оставить сообщение', 'You can leave a message'],
    pending: ['Подключаем микрофон…', 'Connecting microphone…'],
    recording: ['Идёт запись…', 'Recording…'],
    recorded: ['Сообщение записано', 'Message recorded'],
    error: ['Запись недоступна. Проверьте доступ к микрофону.', 'Cannot record. Check microphone access.'],
  };

  useEffect(() => () => task.current?.cancel(), []);
  useEffect(() => {
    if (!take) return;
    const url = URL.createObjectURL(take.blob);
    setTakeUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [take]);

  function greeting() {
    setPhase('greeting');
    media.play(mediaUrl(spec.greeting.src), () => setPhase(take ? 'recorded' : 'ready'));
  }

  function record() {
    media.cancel();
    setPhase('pending');
    task.current = recordTake(() => setPhase('recording'), result => {
      task.current = null;
      if (result) {
        setTake(result);
        setPhase('recorded');
      } else setPhase('error');
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:p-5">
      <p className="text-pretty">{tr(brief, lang)}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-content">
        {spec.checklist.map(item => <li key={item.en}>{tr(item, lang)}</li>)}
      </ul>
      <p className={phase === 'error' ? 'text-sm text-coral' : 'font-mono text-xs text-teal'} role="status">
        {status[phase][ru ? 0 : 1]}
      </p>
      {media.silent && <p className="text-sm text-muted" role="alert">{ru ? 'Не удалось воспроизвести аудио. Прочитайте приветствие ниже или попробуйте ещё раз.' : 'Audio could not play. Read the greeting below or retry.'}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant={phase === 'idle' ? 'primary' : 'ghost'} disabled={busy} onClick={greeting}>
          {ru ? 'Прослушать приветствие' : 'Play greeting'}
        </Button>
        <Button variant={phase === 'idle' ? 'ghost' : 'primary'} disabled={phase === 'idle' || phase === 'greeting' || phase === 'pending'}
          onClick={recording ? () => { task.current?.stop(); } : record}>
          {recording ? ru ? 'Завершить запись' : 'Stop recording'
            : take ? ru ? 'Перезаписать' : 'Record again' : ru ? 'Записать сообщение' : 'Record message'}
        </Button>
        {take && takeUrl && <Button variant="ghost" disabled={busy} onClick={() => media.play(takeUrl, undefined, 0, 35000)}>
          {ru ? 'Прослушать свою запись' : 'Play my message'}
        </Button>}
      </div>
      <p className="text-xs text-muted">
        {ru ? 'Запись до 30 секунд остаётся на устройстве до выхода из урока.' : 'A recording of up to 30 seconds stays on this device until you leave the lesson.'}
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer text-teal">{ru ? 'Приветствие текстом' : 'Greeting transcript'}</summary>
        <p className="mt-2" lang="en">{spec.greetingText.en}</p>
        {ru && spec.greetingText.ru && <p className="mt-1 text-muted">{spec.greetingText.ru}</p>}
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer text-teal">{ru ? 'Составить сообщение письменно' : 'Write a message instead'}</summary>
        <textarea value={draft} onChange={event => setDraft(event.target.value)} rows={4}
          aria-label={ru ? 'Ваше сообщение на английском' : 'Your English message'}
          placeholder={ru ? 'Напишите сообщение на английском…' : 'Write your message in English…'}
          className="mt-2 w-full min-w-0 rounded-sm border border-line bg-ink p-3 text-content" />
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer text-teal">{ru ? 'Сверить с примером' : 'Compare with example'}</summary>
        <p className="mt-2" lang="en">{spec.sampleText.en}</p>
        {ru && spec.sampleText.ru && <p className="mt-1 text-muted">{spec.sampleText.ru}</p>}
        <Button variant="ghost" size="sm" className="mt-2" disabled={busy} onClick={() => media.play(mediaUrl(spec.sample.src))}>
          {ru ? 'Прослушать пример' : 'Play example'}
        </Button>
      </details>
    </div>
  );
}
