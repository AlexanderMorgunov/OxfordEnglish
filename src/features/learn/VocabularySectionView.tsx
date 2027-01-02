import { useEffect, useState, useSyncExternalStore } from 'react';
import { liveQuery } from 'dexie';
import { db } from '@/db/db';
import { captureDataScope, getDataScopeRevision, subscribeDataScope } from '@/features/account/dataScope';
import { isDeleted } from '@/features/sync/resolve';
import type { Section, VocabEntry } from '@/content/schema';
import { usePackMediaUrl } from '@/content/media-base';
import { Button, SegmentedToggle } from '@/shared/ui';
import { playClip, speakWord } from '@/shared/lib/audio';
import { useSpeechAvailable } from '@/shared/lib/useSpeechAvailable';
import { addWordCard } from '@/features/srs/service';
import { useUiLang } from '@/features/i18n/uiLang';
import { exLabels } from '@/features/i18n/ui-strings';

type VocabularySection = Extract<Section, { type: 'vocabulary' }>;

const wordId = (word: string) => 'word:' + word.toLowerCase();

function WordCard({ entry, testMode, added }: { entry: VocabEntry; testMode: boolean; added: boolean }) {
  const packMediaUrl = usePackMediaUrl();
  const canSpeak = useSpeechAvailable();
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';
  const L = exLabels(lang);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const play = () =>
    entry.audio ? playClip(packMediaUrl(entry.audio.src)) : speakWord(entry.word);
  const show = !testMode || revealed;

  return (
    <div className="rounded-md border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <span className="font-mono text-lg text-content">{entry.word}</span>
          {canSpeak && (
            <button
              type="button"
              aria-label={ru ? `Произнести ${entry.word}` : `Pronounce ${entry.word}`}
              className="text-teal transition-opacity hover:opacity-80"
              onClick={play}
            >
              🔊
            </button>
          )}
          {entry.ipa && <span className="font-mono text-xs text-muted">{entry.ipa}</span>}
        </div>
        <button
          type="button"
          disabled={added || saving}
          className="min-h-11 max-w-full font-mono text-2xs uppercase tracking-[0.08em] text-teal hover:underline disabled:text-faint disabled:no-underline"
          onClick={() => {
            setSaving(true);
            void addWordCard(entry.word, entry.ru, entry.example).finally(() => setSaving(false));
          }}
        >
          {added ? L.inReview : L.addReview}
        </button>
      </div>

      {show ? (
        <div className="mt-2">
          <p className="text-base text-content">{entry.ru}</p>
          {entry.example && (
            <p className="mt-1 text-sm text-muted">
              {entry.example}
              {entry.exampleRu && <span className="text-faint"> — {entry.exampleRu}</span>}
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          className="mt-2 font-mono text-2xs uppercase tracking-[0.08em] text-muted hover:text-content"
          onClick={() => setRevealed(true)}
        >
          {L.reveal}
        </button>
      )}
    </div>
  );
}

export function VocabularySectionView({ section }: { section: VocabularySection }) {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const revision = useSyncExternalStore(subscribeDataScope, getDataScopeRevision);
  return <VocabularySession key={section.id + ':' + revision} section={section} ru={ru} />;
}

function VocabularySession({ section, ru }: { section: VocabularySection; ru: boolean }) {
  const [saved, setSaved] = useState(() => new Set<string>());
  useEffect(() => {
    const current = captureDataScope();
    const ids = section.words.map(entry => wordId(entry.word));
    const subscription = liveQuery(() => db.srsCards.bulkGet(ids)).subscribe({
      next: rows => {
        if (current()) setSaved(new Set(rows.flatMap(row => row && !isDeleted(row) ? [row.id] : [])));
      },
      error: () => { if (current()) setSaved(new Set()); },
    });
    return () => subscription.unsubscribe();
  }, [section.words]);
  const [mode, setMode] = useState<'study' | 'test'>('study');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-2xs uppercase tracking-[0.14em] text-muted">
          {section.words.length} {ru ? 'слов' : 'words'}
        </span>
        <div className="flex max-w-full flex-wrap items-center gap-2.5">
          <SegmentedToggle
            ariaLabel={ru ? 'Режим лексики' : 'Vocabulary mode'}
            value={mode}
            onChange={setMode}
            segments={[
              { value: 'study', label: ru ? 'учить' : 'study' },
              { value: 'test', label: ru ? 'тест' : 'test' },
            ]}
          />
          <Button
            size="sm"
            variant="ghost"
            data-onboarding="lesson-add-words"
            onClick={() =>
              section.words.forEach((w) => void addWordCard(w.word, w.ru, w.example))
            }
          >
            {ru ? 'добавить все в повторение' : 'add all to review'}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {section.words.map((entry) => (
          <WordCard key={entry.word} entry={entry} added={saved.has(wordId(entry.word))} testMode={mode === 'test'} />
        ))}
      </div>

    </div>
  );
}
