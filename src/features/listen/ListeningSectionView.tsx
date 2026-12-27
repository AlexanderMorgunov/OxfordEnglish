import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { ListeningSection } from '@/content/schema';
import {
  getDataScopeRevision,
  subscribeDataScope,
} from '@/features/account/dataScope';
import { SpeakerTurn } from '@/features/learn/SpeakerTurn';
import { usePackMediaUrl } from '@/content/media-base';
import { Button, PixelImage, SegmentedToggle } from '@/shared/ui';
import { cn } from '@/shared/lib/cn';
import { ExerciseView } from '@/features/practice/exercises/ExerciseView';
import { useUiLang } from '@/features/i18n/uiLang';
import { resumeExclusive } from '@/shared/lib/audio';
import { activeCueIndex } from './cues';
import { DictationPractice } from './DictationPractice';
import { Waveform } from './Waveform';
import './listening.css';

const RATES = { '0.75': 0.75, '1': 1, '1.25': 1.25 } as const;
type RateKey = keyof typeof RATES;

type Props = { section: ListeningSection; courseId: string; beforeExercises?: ReactNode };

export function ListeningSectionView(props: Props) {
  const scope = useSyncExternalStore(subscribeDataScope, getDataScopeRevision);
  return (
    <ListeningLesson
      key={JSON.stringify([scope, props.courseId, props.section.id])}
      {...props}
    />
  );
}

function ListeningLesson({ section, courseId, beforeExercises }: Props) {
  const packMediaUrl = usePackMediaUrl();
  const ru = useUiLang((s) => s.lang) === 'ru';
  const audioRef = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [rate, setRate] = useState<RateKey>('1');
  const [showTranscript, setShowTranscript] = useState(false);
  const [dictation, setDictation] = useState<boolean | null>(null);
  const [duration, setDuration] = useState(0);
  const [audioError, setAudioError] = useState(false);
  const [invalidLoop, setInvalidLoop] = useState(false);
  const [bounds, setBounds] = useState<{ a: number; b: number | null }>({
    a: 0,
    b: null,
  });
  const loop = useRef<{ a: number; b: number | null; once: boolean }>({
    a: 0,
    b: null,
    once: false,
  });
  const rafId = useRef<number | null>(null);
  const cues = section.transcript ?? [];
  const active = activeCueIndex(time, cues);
  const cast = [
    ...new Map(
      cues.flatMap(({ speaker }) =>
        speaker ? [[speaker.name, speaker] as const] : []
      )
    ).values(),
  ];

  const audio = () => audioRef.current;
  const setLoop = (a: number, b: number | null) => {
    setBounds({ a, b });
    loop.current = { a, b, once: false };
    setInvalidLoop(false);
  };
  const seek = (t: number) => {
    const el = audio();
    if (!el) return;
    if (
      loop.current.once ||
      (bounds.b !== null && (t < bounds.a || t >= bounds.b))
    )
      setLoop(0, null);
    el.currentTime = t;
    setTime(t);
  };
  // The main player and single-cue replay share one element and one boundary watch.
  const checkBoundary = (el: HTMLAudioElement) => {
    const { a, b, once } = loop.current;
    if (b === null || el.currentTime < b) return;
    if (once) {
      el.pause();
      loop.current = { a: 0, b: null, once: false };
    } else if (b > a) {
      el.currentTime = a;
    }
  };
  const stopWatch = () => {
    if (rafId.current !== null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
  };
  // rAF (~16 ms) is the precise stop; the onTimeUpdate check (~250 ms) is a backstop for a hidden tab,
  // where rAF is suspended but timeupdate keeps firing. Self-terminates on paused/ended (a natural end
  // fires `ended`, not `pause`).
  const startWatch = () => {
    if (rafId.current !== null) return;
    const tick = () => {
      const el = audio();
      if (!el || el.paused || el.ended) {
        rafId.current = null;
        return;
      }
      checkBoundary(el);
      rafId.current = requestAnimationFrame(tick);
    };
    rafId.current = requestAnimationFrame(tick);
  };
  useEffect(() => {
    const el = audioRef.current;
    return () => {
      stopWatch();
      el?.pause();
    };
  }, []);

  const playFrom = (start: number, end: number, once = true) => {
    const el = audio();
    if (!el) return;
    setLoop(once ? 0 : start, once ? null : end);
    loop.current = { a: start, b: end, once };
    el.currentTime = start;
    setTime(start);
    resumeExclusive(el, RATES[rate]);
    startWatch();
  };
  const setRateKey = (k: RateKey) => {
    setRate(k);
    const el = audio();
    if (el) el.playbackRate = RATES[k];
  };

  return (
    <div className="flex flex-col gap-4">
      <audio
        ref={audioRef}
        src={packMediaUrl(section.audio.src)}
        // Keep short dialogues buffered across the first service worker takeover and backward seeks.
        preload={(cues.at(-1)?.end ?? Infinity) <= 90 ? 'auto' : 'metadata'}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onError={() => {
          stopWatch();
          setPlaying(false);
          setAudioError(true);
        }}
        onPlay={() => {
          setAudioError(false);
          setPlaying(true);
          setHasPlayed(true);
          startWatch();
        }}
        onPause={() => {
          setPlaying(false);
          stopWatch();
        }}
        onEnded={(event) => {
          const { a, b, once } = loop.current;
          if (!once && b !== null && b > a) {
            event.currentTarget.currentTime = a;
            resumeExclusive(event.currentTarget, RATES[rate]);
            return;
          }
          loop.current = { a: 0, b: null, once: false };
          setPlaying(false);
          stopWatch();
        }}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime);
          checkBoundary(e.currentTarget);
        }}
      />

      <div className="listen-player flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-4">
        <div className="flex w-full flex-wrap items-center gap-3">
          {cast.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {cast.map((speaker) => {
                const speaking =
                  playing && cues[active]?.speaker?.name === speaker.name;
                return (
                  <span
                    key={speaker.name}
                    className={cn(
                      'inline-flex min-w-22 items-center gap-2 rounded-md px-2 py-1 text-sm',
                      speaking && 'bg-surface-2 font-semibold text-teal'
                    )}
                  >
                    <PixelImage
                      src={packMediaUrl(speaker.portrait.src)}
                      alt=""
                      width={32}
                      height={32}
                      className="rounded-md"
                    />
                    {speaker.name}
                    {speaking && (
                      <span aria-label={ru ? 'говорит' : 'speaking'} role="img">
                        ♪
                      </span>
                    )}
                  </span>
                );
              })}
              {section.replyInPauses &&
                playing &&
                active < 0 &&
                time < (cues.at(-1)?.end ?? 0) && (
                  <span className="text-sm font-semibold text-teal">
                    {ru ? 'Ваша реплика' : 'Your turn'}
                  </span>
                )}
            </div>
          )}
          <Waveform
            src={packMediaUrl(section.audio.src)}
            time={time}
            duration={duration}
            a={bounds.a}
            b={bounds.b}
            seek={seek}
          />
        </div>
        <Button
          className="listen-main"
          onClick={() => {
            const el = audio();
            if (!el) return;
            if (playing) el.pause();
            else {
              if (loop.current.once) setLoop(0, null);
              else if (
                bounds.b !== null &&
                (el.currentTime < bounds.a || el.currentTime >= bounds.b)
              )
                el.currentTime = bounds.a;
              if (audioError) el.load();
              resumeExclusive(el, RATES[rate]);
            }
          }}
        >
          {playing
            ? ru
              ? '❚❚ пауза'
              : '❚❚ pause'
            : ru
              ? '▶ слушать'
              : '▶ play'}
        </Button>
        <SegmentedToggle
          ariaLabel={ru ? 'Скорость воспроизведения' : 'Playback speed'}
          value={rate}
          onChange={setRateKey}
          segments={[
            { value: '0.75', label: '0.75×' },
            { value: '1', label: '1×' },
            { value: '1.25', label: '1.25×' },
          ]}
        />
        <div className="listen-loop flex max-w-full flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            title={ru ? 'Начало повтора' : 'Start of loop'}
            onClick={() => setLoop(audio()?.currentTime ?? time, null)}
          >
            A: {bounds.a.toFixed(1)}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title={ru ? 'Конец повтора' : 'End of loop'}
            aria-pressed={bounds.b !== null}
            onClick={() => {
              const b = audio()?.currentTime ?? time;
              if (b - bounds.a < 0.1) {
                setInvalidLoop(true);
                return;
              }
              playFrom(bounds.a, b, false);
            }}
          >
            {bounds.b === null ? 'B' : 'B: ' + bounds.b.toFixed(1)}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setLoop(0, null)}>
            {ru ? 'сбросить петлю' : 'clear loop'}
          </Button>
        </div>
      </div>

      {invalidLoop && (
        <p role="alert">
          {ru
            ? 'Поставьте точку B хотя бы на 0,1 с позже A.'
            : 'Set B at least 0.1 seconds after A.'}
        </p>
      )}
      {audioError && (
        <p role="alert">
          {ru
            ? 'Аудио недоступно. Проверьте подключение и нажмите «Слушать» ещё раз.'
            : 'Audio unavailable. Check your connection and press Play again.'}
        </p>
      )}
      {!hasPlayed ? (
        <p className="font-mono text-2xs text-muted">
          {ru
            ? 'сначала послушайте — расшифровка откроется после первого воспроизведения.'
            : 'listen first — the transcript unlocks after you play once.'}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={showTranscript}
            onClick={() => setShowTranscript((v) => !v)}
          >
            {showTranscript
              ? ru
                ? 'скрыть расшифровку'
                : 'hide transcript'
              : ru
                ? 'показать расшифровку'
                : 'show transcript'}
          </Button>
          {cues.length > 0 && (
            <Button
              size="sm"
              variant={dictation ? 'primary' : 'ghost'}
              aria-expanded={!!dictation}
              onClick={() => setDictation((v) => !v)}
            >
              {ru ? 'диктант' : 'dictation'}
            </Button>
          )}
        </div>
      )}

      {showTranscript && cues.length > 0 && (
        <ul className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4">
          {cues.map((cue, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => playFrom(cue.start, cue.end)}
                aria-current={playing && i === active ? 'true' : undefined}
                className={cn(
                  'w-full rounded-sm px-2 py-1 text-left text-base transition-colors',
                  playing && i === active
                    ? 'bg-surface-2 text-teal'
                    : 'text-content hover:bg-surface-2'
                )}
              >
                <SpeakerTurn as="span" speaker={cue.speaker}>
                  <span lang="en">{cue.en}</span>
                  {cue.ru && (
                    <span className="ml-2 text-muted">—&nbsp;{cue.ru}</span>
                  )}
                </SpeakerTurn>
              </button>
            </li>
          ))}
        </ul>
      )}

      {dictation !== null && cues.length > 0 && (
        <DictationPractice
          courseId={courseId}
          visible={dictation}
          cues={cues}
          playing={playing ? active : -1}
          onPlay={(cue) => playFrom(cue.start, cue.end)}
        />
      )}

      {beforeExercises}

      {section.exercises.length > 0 && (
        <div className="flex flex-col gap-3.5">
          {beforeExercises && (
            <h3 className="mb-1 border-b border-line pb-2 text-xl font-semibold">
              {ru ? 'Задания к звонку' : 'Listening exercises'}
            </h3>
          )}
          {section.exercises.map((exercise) => (
            <ExerciseView key={exercise.id} exercise={exercise} />
          ))}
        </div>
      )}
    </div>
  );
}
