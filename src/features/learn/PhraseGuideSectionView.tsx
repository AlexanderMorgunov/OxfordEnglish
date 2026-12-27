import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { liveQuery } from 'dexie';
import type { PhraseGuideEntry, PhraseGuideSection } from '@/content/schema';
import { usePackMediaUrl } from '@/content/media-base';
import { db } from '@/db/db';
import { captureDataScope, getDataScopeRevision, subscribeDataScope } from '@/features/account/dataScope';
import { exLabels } from '@/features/i18n/ui-strings';
import { useUiLang } from '@/features/i18n/uiLang';
import { addPhraseCard } from '@/features/srs/service';
import { restoreSrsCard } from '@/features/sync/local';
import { isDeleted } from '@/features/sync/resolve';
import { resumeExclusive } from '@/shared/lib/audio';
import { Button } from '@/shared/ui';

type CardState = 'new' | 'saved' | 'deleted' | 'loading' | 'error';
type ReadState = { status: 'loading' | 'ready' | 'error'; cards: Record<string, 'saved' | 'deleted'> };
type Props = { section: PhraseGuideSection; dayId: string };

const cardId = (phrase: string) => `phrase:${phrase.toLowerCase()}`;

function Example({ example }: { example: PhraseGuideEntry['examples'][number] }) {
  return <div className="min-w-0 border-l-2 border-teal-dim pl-3">
    <p lang="en" className="font-mono text-sm leading-relaxed [overflow-wrap:anywhere]">{example.en}</p>
    <p lang="ru" className="mt-1 text-sm leading-relaxed text-muted">{example.ru}</p>
  </div>;
}

function PhraseCard({ entry, dayId, state, onSaved }: {
  entry: PhraseGuideEntry;
  dayId: string;
  state: CardState;
  onSaved: () => void;
}) {
  const lang = useUiLang(s => s.lang);
  const ru = lang === 'ru';
  const labels = exLabels(lang);
  const mediaUrl = usePackMediaUrl();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const blocked = saving || state === 'saved' || state === 'loading' || state === 'error';

  useEffect(() => {
    const element = audio.current;
    return () => element?.pause();
  }, []);

  const play = () => {
    const element = audio.current;
    if (!element) return;
    if (playing) {
      element.pause();
      return;
    }
    if (audioError) {
      setAudioError(false);
      element.load();
    }
    if (element.ended) element.currentTime = 0;
    resumeExclusive(element);
  };

  const save = async () => {
    if (blocked) return;
    const current = captureDataScope();
    setSaving(true);
    setSaveError(false);
    let saved = false;
    try {
      if (state === 'deleted') saved = Boolean(await restoreSrsCard(cardId(entry.phrase), current));
      if (!saved && current()) saved = await addPhraseCard(entry.phrase, entry.ru, entry.context, dayId);
    } catch {
      saved = false;
    }
    if (!current()) return;
    setSaving(false);
    if (saved) onSaved();
    else setSaveError(true);
  };

  const audioLabel = audioError ? ru ? 'Повторить аудио' : 'Retry audio'
    : playing ? ru ? 'Пауза' : 'Pause' : ru ? 'Слушать' : 'Listen';
  const saveLabel = state === 'saved' ? labels.inReview
    : saving ? ru ? 'Сохраняем…' : 'Saving…'
    : state === 'loading' ? ru ? 'Проверяем…' : 'Checking…'
    : saveError ? ru ? 'Повторить' : 'Retry'
    : state === 'deleted' ? ru ? 'Вернуть в повторение' : 'Restore to review'
    : labels.addReview;

  return <article className={`min-w-0 rounded-lg border bg-surface p-4 ${state === 'saved' ? 'border-teal-dim' : 'border-line'}`}>
    <h3 lang="en" className="font-mono text-lg font-semibold leading-relaxed [overflow-wrap:anywhere]">{entry.phrase}</h3>
    <p lang="ru" className="mt-1 text-lg font-semibold leading-relaxed text-teal">{entry.ru}</p>
    <audio ref={audio} src={mediaUrl(entry.audio.src)} preload="none"
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onError={() => { setPlaying(false); setAudioError(true); }} />
    <div className="my-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button variant="ghost" className="min-h-11 border-teal-dim text-teal" aria-label={`${audioLabel} ${entry.phrase}`} aria-pressed={playing} onClick={play}>
        <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span>{audioLabel}
      </Button>
      <button type="button" aria-disabled={blocked} aria-label={`${saveLabel} ${entry.phrase}`}
        className={`min-h-11 max-w-full font-mono text-2xs uppercase tracking-[0.08em] text-teal [overflow-wrap:anywhere] ${blocked ? 'cursor-default' : 'hover:underline'}`}
        onClick={() => void save()}>{saveLabel}</button>
    </div>
    {audioError && <p role="status" className="mb-3 text-sm text-amber">{ru ? 'Не удалось воспроизвести фразу. Попробуйте ещё раз.' : 'Could not play the phrase. Try again.'}</p>}
    {saveError && state !== 'saved' && <p role="status" className="mb-3 text-sm text-amber">{ru ? 'Не удалось добавить фразу. Попробуйте ещё раз.' : 'Could not add the phrase. Try again.'}</p>}
    <span className="sr-only" role="status">{state === 'saved' ? ru ? 'Фраза в повторении' : 'Phrase in review' : ''}</span>
    <div className="border-t border-line pt-3">
      <p className="mb-1 font-mono text-2xs uppercase tracking-[0.08em] text-muted">{ru ? 'Когда используется' : 'When to use it'}</p>
      <p lang="ru" className="mb-3 text-base leading-relaxed">{entry.usageRu}</p>
      <Example example={entry.examples[0]!} />
    </div>
    {(entry.examples.length > 1 || entry.otherContextsRu) && <details className="mt-3 border-t border-line pt-1">
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm text-teal hover:underline">{ru ? 'Другие примеры и ситуации' : 'More examples and situations'}</summary>
      <div className="flex flex-col gap-3 pb-1">
        {entry.examples.slice(1).map(example => <Example key={example.en} example={example} />)}
        {entry.otherContextsRu && <div>
          <p className="mb-1 font-mono text-2xs uppercase tracking-[0.08em] text-muted">{ru ? 'Где ещё пригодится' : 'Where else to use it'}</p>
          <p lang="ru" className="text-sm leading-relaxed">{entry.otherContextsRu}</p>
        </div>}
      </div>
    </details>}
  </article>;
}

function PhraseGuideSession({ section, dayId }: Props) {
  const ru = useUiLang(s => s.lang) === 'ru';
  const [read, setRead] = useState<ReadState>({ status: 'loading', cards: {} });
  const [request, setRequest] = useState(0);
  useEffect(() => {
    const current = captureDataScope();
    let alive = true;
    const ids = section.phrases.map(entry => cardId(entry.phrase));
    const subscription = liveQuery(() => db.srsCards.bulkGet(ids)).subscribe({
      next: rows => {
        if (!alive || !current()) return;
        const cards: ReadState['cards'] = {};
        for (const row of rows) if (row) cards[row.id] = isDeleted(row) ? 'deleted' : 'saved';
        setRead({ status: 'ready', cards });
      },
      error: () => { if (alive && current()) setRead({ status: 'error', cards: {} }); },
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, [section, request]);

  return <div className="flex flex-col gap-4">
    <p className="text-sm leading-relaxed text-muted">{ru ? 'Запоминайте выражения целиком. Добавляйте в повторение те, которые хотите закрепить.' : 'Learn the expressions as a whole. Add the ones you want to remember to review.'}</p>
    {read.status === 'error' && <div role="status" className="text-sm text-amber">
      {ru ? 'Не удалось загрузить состояние повторения.' : 'Could not load review status.'}{' '}
      <button className="min-h-11 text-teal underline" onClick={() => {
        setRead({ status: 'loading', cards: {} });
        setRequest(n => n + 1);
      }}>{ru ? 'Повторить' : 'Retry'}</button>
    </div>}
    {section.phrases.map(entry => {
      const id = cardId(entry.phrase);
      return <PhraseCard key={id} entry={entry} dayId={dayId} state={read.status === 'ready' ? read.cards[id] ?? 'new' : read.status}
        onSaved={() => setRead(previous => ({ status: 'ready', cards: { ...previous.cards, [id]: 'saved' } }))} />;
    })}
  </div>;
}

export function PhraseGuideSectionView(props: Props) {
  const revision = useSyncExternalStore(subscribeDataScope, getDataScopeRevision);
  return <PhraseGuideSession key={`${props.section.id}:${revision}`} {...props} />;
}
