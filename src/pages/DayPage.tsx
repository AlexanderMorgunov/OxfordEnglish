import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { PackMediaBase } from '@/content/media-base';
import { useOfflineCallAudio } from '@/features/listen/useOfflineCallAudio';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { TELEPHONING_BASE, useContentStore, useTelephoningStore } from '@/content/store';
import { ContentLoadError } from '@/content/ContentLoadError';
import { PracticeSectionView } from '@/features/practice/PracticeSectionView';
import { GrammarSectionView } from '@/features/learn/GrammarSectionView';
import { ReadingSectionView } from '@/features/learn/ReadingSectionView';
import { VocabularySectionView } from '@/features/learn/VocabularySectionView';
import { PhraseGuideSectionView } from '@/features/learn/PhraseGuideSectionView';
import { ListeningSectionView } from '@/features/listen/ListeningSectionView';
import { PuzzleSection } from '@/features/puzzle/PuzzleSection';
import { puzzleWords } from '@/features/puzzle/generate';
import { DaySummary, type NextDay } from '@/features/learn/DaySummary';
import { loadAttempts } from '@/features/progress/queries';
import { resultsFromAttempts, dayActivityIds } from '@/features/progress/completion';
import { useSessionResults } from '@/features/progress/sessionResults';
import { Eyebrow, PageStub, PixelImage } from '@/shared/ui';
import { useUiLang, tr } from '@/features/i18n/uiLang';
import type { LoadedPack } from '@/content/loader';
import type { PhraseGuideSection, Section } from '@/content/schema';
import { useCourseNavigation } from '@/features/course/navigation';
import { captureDataScope, getDataScopeRevision, subscribeDataScope } from '@/features/account/dataScope';
import { localTelephoningPreview, useTelephoningAllowed } from '@/features/games/availability';
import { TelephoningGate } from '@/features/course/TelephoningGate';
import { isNativePlatform } from '@/shared/lib/platform';
import { loadTelephoningMedia } from '@/content/private-telephoning';

function nextDayOf(pack: LoadedPack, dayId: string): NextDay | null {
  const ordered = pack.units.flatMap((u) => u.days.map((d) => ({ unitId: u.id, day: d })));
  const idx = ordered.findIndex((o) => o.day.id === dayId);
  const nxt = idx >= 0 ? ordered[idx + 1] : undefined;
  return nxt ? { unitId: nxt.unitId, dayId: nxt.day.id, title: nxt.day.title } : null;
}

/** unitId when `dayId` is the LAST day of its unit — the point to offer a checkpoint. */
function unitCheckpointOf(pack: LoadedPack, dayId: string): string | null {
  const unit = pack.units.find((u) => u.days.some((d) => d.id === dayId));
  const last = unit?.days[unit.days.length - 1];
  return last && last.id === dayId ? unit.id : null;
}

/** A level needs a real tier's worth of days before an exit test is meaningful. */
const MIN_EXIT_DAYS = 5;

/** level when `dayId` is the LAST day of its level — the point to offer an exit test. */
function levelExitOf(pack: LoadedPack, dayId: string): string | null {
  const all = pack.units.flatMap((u) => u.days);
  const day = all.find((d) => d.id === dayId);
  if (!day?.level) return null;
  const sameLevel = all.filter((d) => d.level === day.level);
  if (sameLevel.length < MIN_EXIT_DAYS) return null;
  const last = sameLevel[sameLevel.length - 1];
  return last && last.id === dayId ? day.level : null;
}

const SECTION_LABEL: Record<string, { en: string; ru: string }> = {
  grammar: { en: 'grammar', ru: 'грамматика' },
  vocabulary: { en: 'vocabulary', ru: 'лексика' },
  'phrase-guide': { en: 'vocabulary', ru: 'лексика' },
  reading: { en: 'reading', ru: 'чтение' },
  listening: { en: 'listening', ru: 'аудирование' },
  practice: { en: 'practice', ru: 'практика' },
};

function LessonSectionHeading({ section }: { section: Section }) {
  const lang = useUiLang((s) => s.lang);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-line pb-2">
      <div className="flex max-w-full items-center gap-2.5">
        <PixelImage
          src={`/assets/pixel/sections/${section.type === 'phrase-guide' ? 'vocabulary' : section.type}.png`}
          alt=""
          className="h-6 w-6 shrink-0"
        />
        <span className="font-mono text-sm text-amber">
          {SECTION_LABEL[section.type]?.[lang] ?? section.type}
        </span>
      </div>
      <h2 className="min-w-0 flex-[1_1_14rem] text-xl font-semibold tracking-tight">
        {tr(section.title, lang)}
      </h2>
    </div>
  );
}

function LessonPhraseGuide({ section, dayId, className }: {
  section: PhraseGuideSection;
  dayId: string;
  className?: string;
}) {
  const lang = useUiLang((s) => s.lang);
  return (
    <section id={section.id} aria-label={tr(section.title, lang)}
      data-onboarding="lesson-phrase-guide" className={className}>
      <LessonSectionHeading section={section} />
      <PhraseGuideSectionView section={section} dayId={dayId} />
    </section>
  );
}

export function DayPage() {
  const { unitId, dayId } = useParams();
  const telephoning = unitId?.startsWith('tel-') ?? false;
  if (telephoning) return <TelephoningGate>{localTelephoningPreview
    ? <PackMediaBase value={TELEPHONING_BASE}><LessonDay key={dayId} telephoning /></PackMediaBase>
    : <PrivateTelephoningDay key={dayId} />}</TelephoningGate>;
  return (
    <LessonDay key={dayId} telephoning={false} />
  );
}

function PrivateTelephoningDay() {
  const { dayId, unitId } = useParams();
  const { pack, status, load } = useTelephoningStore();
  const allowed = useTelephoningAllowed();
  const day = pack?.units.find(unit => unit.id === unitId)?.days.find(item => item.id === dayId);
  const ru = useUiLang(s => s.lang === 'ru');
  const [media, setMedia] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const refreshAt = useRef<number | null>(null);
  useEffect(() => { if (allowed) void load(); }, [allowed, load]);
  useEffect(() => {
    if (!day || !allowed) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      void loadTelephoningMedia(day, controller.signal).then(urls => {
        if (controller.signal.aborted) return;
        refreshAt.current = Date.now() + 40 * 60_000;
        setFailed(false);
        setMedia(urls);
        if (!isNativePlatform()) timer = setTimeout(refresh, 40 * 60_000);
      }, () => {
        if (controller.signal.aborted) return;
        if (refreshAt.current !== null) timer = setTimeout(refresh, 60_000);
        else setFailed(true);
      });
    };
    const remaining = isNativePlatform() ? 0 : (refreshAt.current ?? 0) - Date.now();
    if (remaining > 0) timer = setTimeout(refresh, remaining);
    else refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [day, retry, allowed]);
  if (status === 'error') return <ContentLoadError retry={load} />;
  if (status === 'ready' && !day) return <PageStub eyebrow="404" title={ru ? 'День не найден' : 'Day not found'} />;
  if (failed) return <ContentLoadError retry={async () => { setFailed(false); setRetry(n => n + 1); }} />;
  if (!media) return <p role="status">{ru ? 'Загружаем урок…' : 'Loading lesson…'}</p>;
  return <PackMediaBase value={media}><LessonDay key={dayId} telephoning /></PackMediaBase>;
}

function LessonDay({ telephoning }: { telephoning: boolean }) {
  const { dayId, unitId } = useParams();
  const fromReader = useSearchParams()[0].get('from') === 'reader';
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';
  const { status, pack, load } = useStore(telephoning ? useTelephoningStore : useContentStore);
  const hydrate = useSessionResults((s) => s.hydrate);
  const resetResults = useSessionResults((s) => s.reset);
  const scopeRevision = useSyncExternalStore(subscribeDataScope, getDataScopeRevision);
  const [runKey, setRunKey] = useState(0);
  const unit = pack?.units.find(unit => unit.id === unitId);
  const day = unit?.days.find(day => day.id === dayId);
  useOfflineCallAudio(telephoning && localTelephoningPreview ? day : undefined, TELEPHONING_BASE, telephoning && localTelephoningPreview ? pack : null);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const current = captureDataScope();
    let alive = true;
    void loadAttempts().then((attempts) => {
      if (alive && current()) hydrate(resultsFromAttempts(attempts));
    });
    return () => { alive = false; };
  }, [hydrate, scopeRevision]);

  useEffect(() => {
    if (status === 'ready' && pack && unit && day) useCourseNavigation.getState().openDay(pack.manifest.id, unit.id, day.id);
  }, [status, pack, unit, day, telephoning]);

  if (status === 'idle' || status === 'loading') {
    return <p role="status" className="font-mono text-sm text-muted">{ru ? 'загрузка дня…' : 'loading day…'}</p>;
  }
  if (status === 'error') return <ContentLoadError retry={load} />;

  if (!day || !pack) {
    return (
      <PageStub eyebrow="404" title={ru ? 'День не найден' : 'Day not found'}>
        {ru ? 'Нет дня с id ' : 'No day with id '}
        <code className="font-mono text-amber">{dayId}</code>
        {ru ? ' в загруженном паке.' : ' in the loaded pack.'}
      </PageStub>
    );
  }

  const redo = () => {
    resetResults(dayActivityIds(day));
    setRunKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Grid review (crossword / word-search) is built from the day's vocabulary and shown under the
  // practice block.
  const puzzleEntries = day.sections
    .flatMap((s) => (s.type === 'vocabulary' ? s.words : []))
    .map((w) => ({ word: w.word, clue: w.ru }));
  const canPuzzle = puzzleWords(puzzleEntries).length >= 3;

  return (
    <article className="reading-column">
      <Link to={telephoning ? `/courses/telephoning${fromReader ? '?from=reader' : ''}` : `/?unit=${encodeURIComponent(unitId ?? '')}${fromReader ? '&from=reader' : ''}`} className="mb-4 inline-flex min-h-11 items-center text-sm text-teal underline">← {telephoning ? 'English for Telephoning' : ru ? 'К дням темы' : 'Back to topic days'}</Link>
      <Eyebrow className="mb-3.5">{ru ? 'учебный день' : 'learning day'} · {day.id}</Eyebrow>
      <h1 className="mb-10 text-2xl font-bold tracking-tight text-balance">
        {tr(day.title, lang)}
      </h1>

      <div className="flex flex-col gap-12">
        {day.sections.map((section, index) => {
          const key = `${section.id}.${runKey}`;
          const following = day.sections[index + 1];
          if (section.type === 'phrase-guide') {
            if (day.sections[index - 1]?.type === 'listening') return null;
            return <LessonPhraseGuide key={key} section={section} dayId={day.id} />;
          }
          return (
            <section key={key} aria-label={tr(section.title, lang)} data-onboarding={`lesson-${section.type}`}>
              <LessonSectionHeading section={section} />
              {section.type === 'grammar' ? (
                <GrammarSectionView section={section} />
              ) : section.type === 'vocabulary' ? (
                <VocabularySectionView section={section} />
              ) : section.type === 'reading' ? (
                <ReadingSectionView section={section} showGlossaryList={!telephoning} />
              ) : section.type === 'listening' ? (
                <ListeningSectionView
                  section={section}
                  courseId={pack.manifest.id}
                  beforeExercises={following?.type === 'phrase-guide'
                    ? <LessonPhraseGuide section={following} dayId={day.id} className="my-8" />
                    : undefined}
                />
              ) : (
                <div className="flex flex-col gap-8">
                  <PracticeSectionView section={section} />
                  {canPuzzle && <PuzzleSection entries={puzzleEntries} />}
                </div>
              )}
            </section>
          );
        })}

        <DaySummary
          day={day}
          next={pack ? nextDayOf(pack, day.id) : null}
          checkpointUnitId={pack && !telephoning ? unitCheckpointOf(pack, day.id) : null}
          levelExitId={pack && !telephoning ? levelExitOf(pack, day.id) : null}
          onRedo={redo}
          requireCorrectAnswers={telephoning}
        />
      </div>
    </article>
  );
}
