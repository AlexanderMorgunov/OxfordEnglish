import { useLayoutEffect, useRef } from 'react';
import { usePackMediaUrl } from '@/content/media-base';
import { useUiLang } from '@/features/i18n/uiLang';
import { exLabels } from '@/features/i18n/ui-strings';
import { VoiceMessage } from '@/features/role-call/VoiceOptions';
import { compareReply } from '@/features/role-call/compare';
import { Button, PixelImage } from '@/shared/ui';
import {
  checkDraft,
  complete,
  edit,
  inputValue,
  matchesSpeech,
} from './practice';
import type { Cue, Intensity, ResponseState } from './practice';
import type { usePhraseInput } from './usePhraseInput';

const icons = {
  free: 'M5 5l14 14m-5 0h5v-5M4 19l5-5m5-5 5-5m-5 0h5v5',
  written: 'm4 15 12-12 5 5L9 20l-6 1zM14 5l5 5',
  intensive: 'M4 5h16v5H4zM4 14h16v5H4z',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
};
export function DictationIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="20"
      height="20"
      className="shrink-0"
      aria-hidden="true"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={icons[name]} />
    </svg>
  );
}

type Input = ReturnType<typeof usePhraseInput>;
type Prompt = NonNullable<Input['attempt']>['prompt'];

function SpeechPrompt({
  prompt,
  accept,
  retry,
  cancel,
  stop,
}: {
  prompt: Prompt;
  accept: (text: string) => void;
  retry: (prefix: string) => void;
  cancel: () => void;
  stop: () => void;
}) {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const box = useRef<HTMLDivElement>(null);
  const state = prompt.kind === 'recording' ? prompt.phase : prompt.kind;
  useLayoutEffect(() => {
    const target = box.current?.querySelector<HTMLButtonElement>('button');
    if (
      document.activeElement === document.body ||
      box.current?.contains(document.activeElement)
    ) {
      target?.focus();
    }
  }, [state]);
  if (prompt.kind === 'error')
    return (
      <div className="dict-message" ref={box}>
        <VoiceMessage error={prompt.code} />
        <div className="dict-actions">
          <Button data-next onClick={() => retry(prompt.prefix)}>
            {ru ? 'Повторить попытку' : 'Try again'}
          </Button>
          <button onClick={cancel}>{ru ? 'Назад' : 'Back'}</button>
        </div>
      </div>
    );
  if (prompt.kind === 'recording')
    return (
      <div className="dict-message" ref={box}>
        <strong role="status">
          {prompt.phase === 'starting'
            ? ru
              ? 'Подключаем микрофон…'
              : 'Opening microphone…'
            : prompt.phase === 'finishing'
              ? ru
                ? 'Распознаём…'
                : 'Recognizing…'
              : ru
                ? 'Говорите…'
                : 'Listening…'}
        </strong>
        {prompt.text && <p lang="en">{prompt.text}</p>}
        <div className="dict-actions">
          {prompt.phase === 'listening' && (
            <Button data-next onClick={stop}>
              {ru ? 'Готово' : 'Done'}
            </Button>
          )}
          <button onClick={cancel}>{ru ? 'Отменить' : 'Cancel'}</button>
        </div>
      </div>
    );
  const partial = prompt.kind === 'partial';
  return (
    <div className="dict-message" ref={box}>
      <div role="status">
        <p className="text-sm text-muted">
          {partial
            ? ru
              ? 'Запись прервалась. Скажите только оставшуюся часть.'
              : 'Recording stopped. Say just the rest.'
            : ru
              ? 'Распознано'
              : 'Recognized'}
        </p>
        <p lang="en">{prompt.text}</p>
        {!partial && (
          <p>
            {ru ? 'Заменить текст в поле?' : 'Replace the text in the field?'}
          </p>
        )}
      </div>
      <div className="dict-actions">
        {partial ? (
          <>
            <Button data-next onClick={() => retry(prompt.text)}>
              <DictationIcon name="mic" />
              {ru ? 'Договорить' : 'Finish reply'}
            </Button>
            <button onClick={() => retry('')}>
              {ru ? 'Сказать заново' : 'Say it again'}
            </button>
          </>
        ) : (
          <Button data-next onClick={() => accept(prompt.text)}>
            {ru ? 'Заменить' : 'Replace'}
          </Button>
        )}
        <button onClick={cancel}>
          {partial
            ? ru
              ? 'Отменить'
              : 'Cancel'
            : ru
              ? 'Оставить свой текст'
              : 'Keep my text'}
        </button>
      </div>
    </div>
  );
}

function Feedback({ expected, heard }: { expected: string; heard: string }) {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const diff = compareReply(heard, expected);
  return (
    <div role="status" className="dict-message">
      <p className="text-sm text-coral">
        {ru
          ? 'Проверьте слова и попробуйте ещё раз.'
          : 'Check the words and try again.'}
      </p>
      <p>
        <span className="text-muted text-xs">
          {ru ? 'Ваш ответ' : 'Your answer'} ·{' '}
        </span>
        <span lang="en">{heard}</span>
      </p>
      <p>
        <span className="text-muted text-xs">
          {ru ? 'Образец' : 'Example'} ·{' '}
        </span>
        <span lang="en">
          {diff.expected.map((w, i) => (
            <span key={i}>
              {i > 0 && ' '}
              {w.matched ? (
                w.text
              ) : (
                <strong className="text-teal underline">{w.text}</strong>
              )}
            </span>
          ))}
        </span>
      </p>
    </div>
  );
}

type RowProps = {
  cue: Cue;
  row: ResponseState;
  index: number;
  mode: Intensity;
  notice: string;
  input: Input;
  playing: boolean;
  onPlay: (cue: Cue) => void;
  next: (index: number, selector?: string) => void;
  update: (index: number, value: ResponseState) => void;
  grade: (index: number, value: ResponseState) => void;
};
export function DictationRow({
  cue,
  row,
  index,
  mode,
  notice,
  input,
  playing,
  onPlay,
  next,
  grade,
  update,
}: RowProps) {
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';
  const media = usePackMediaUrl();
  const { voice, attempt } = input;
  const prompt = attempt?.index === index ? attempt.prompt : undefined;
  const done = complete(row, mode);
  const text = inputValue(row, mode);
  const dictating = mode === 'free' && !!row.voice;
  const oral = mode === 'intensive' && row.written;
  const micLabel = ru
    ? 'Надиктовать фразу ' + (index + 1)
    : 'Dictate phrase ' + (index + 1);
  const check = () => {
    if (text.trim()) grade(index, checkDraft(row, mode, cue.en));
  };
  const accept = (result: string) => {
    input.cancel();
    if (oral) {
      const matched = matchesSpeech(result, cue.en);
      grade(index, {
        ...row,
        spoken: matched,
        mistake: matched ? undefined : result,
      });
    } else {
      next(index);
      update(index, {
        ...row,
        voice: { text: result, checked: false },
        mistake: undefined,
      });
    }
  };
  const listen = (prefix = '') => {
    input.listen(index, cue, row, accept, prefix);
  };
  const revise = () => {
    next(index);
    update(index, edit(row, mode, text));
  };
  const abort = () => {
    next(index);
    input.cancel();
  };
  return (
    <article
      className={'dict-row' + (done ? ' dict-done' : '')}
      data-row={index}
      aria-label={(ru ? 'Фраза ' : 'Phrase ') + (index + 1)}
    >
      <div className="dict-row-head">
        <div className="flex items-center gap-2">
          {cue.speaker && (
            <>
              <PixelImage
                alt=""
                width={38}
                height={38}
                className="rounded-full bg-surface-2"
                src={media(cue.speaker.portrait.src)}
              />
              <strong lang="en">{cue.speaker.name}</strong>
            </>
          )}
          <span className="font-mono text-xs text-muted">№ {index + 1}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="dict-soft"
            data-replay
            aria-pressed={playing}
            onClick={() => onPlay(cue)}
          >
            <span aria-hidden="true">▶</span>
            {ru ? 'Фраза' : 'Phrase'}
          </button>
          <button
            aria-expanded={row.revealed}
            onClick={() => update(index, { ...row, revealed: !row.revealed })}
          >
            <DictationIcon name="eye" />
            {row.revealed ? (ru ? 'Скрыть' : 'Hide') : ru ? 'Ответ' : 'Answer'}
          </button>
        </div>
      </div>
      {mode === 'intensive' && (
        <div className="dict-steps" role="status">
          {row.written ? (
            <strong className="text-teal">
              {ru ? '✓ Написано' : '✓ Written'}
            </strong>
          ) : (
            <strong>
              <DictationIcon name="written" />
              {ru ? '1. Напишите' : '1. Write'}
            </strong>
          )}
          <span aria-hidden="true">›</span>
          {row.spoken ? (
            <strong className="text-teal">
              {ru ? '✓ Сказано' : '✓ Spoken'}
            </strong>
          ) : (
            <span className={oral ? 'font-bold text-content' : 'text-muted'}>
              <DictationIcon name="mic" />
              {ru ? '2. Скажите' : '2. Speak'}
            </span>
          )}
        </div>
      )}
      {row.revealed && (
        <p className="dict-message" lang="en">
          {cue.en}
        </p>
      )}
      {done ? (
        <div className="dict-actions">
          <strong role="status" className="text-teal">
            {ru ? '✓ Верно' : '✓ Correct'}
          </strong>
          <span lang="en">{cue.en}</span>
          <button onClick={revise}>{ru ? 'Изменить' : 'Edit'}</button>
        </div>
      ) : (
        <>
          {oral && (
            <p className="dict-message">
              <span className="text-xs text-muted block">
                {ru ? 'Ваш письменный ответ' : 'Your written answer'}
              </span>
              <span lang="en">{row.typed}</span>
            </p>
          )}
          {prompt && (
            <SpeechPrompt
              prompt={prompt}
              accept={accept}
              retry={listen}
              cancel={abort}
              stop={input.stop}
            />
          )}
          {(!prompt || (!oral && prompt.kind === 'error')) &&
            (oral ? (
              <div className="dict-actions">
                <Button
                  data-next
                  disabled={!voice.ready}
                  aria-describedby={notice}
                  onClick={() => listen()}
                >
                  <DictationIcon name="mic" />
                  {row.mistake
                    ? ru
                      ? 'Сказать ещё раз'
                      : 'Try again'
                    : ru
                      ? 'Сказать'
                      : 'Speak'}
                </Button>
                <button onClick={revise}>
                  {ru ? 'Изменить текст' : 'Edit text'}
                </button>
              </div>
            ) : (
              <>
                <div className="dict-entry">
                  <div className="dict-editor">
                    <textarea
                      rows={1}
                      data-next
                      value={text}
                      spellCheck={false}
                      autoComplete="off"
                      aria-label={
                        (ru ? 'Ответ на фразу ' : 'Answer to phrase ') +
                        (index + 1)
                      }
                      placeholder={ru ? 'Введите фразу…' : 'Type the phrase…'}
                      onChange={(e) => {
                        if (prompt) input.cancel();
                        update(index, edit(row, mode, e.target.value));
                      }}
                      onKeyDown={(event) => {
                        if (
                          event.key === 'Enter' &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault();
                          if (prompt) input.cancel();
                          check();
                        }
                      }}
                    />
                    {mode === 'free' && (
                      <button
                        className="dict-soft dict-mic"
                        disabled={!voice.ready}
                        title={micLabel}
                        aria-label={micLabel}
                        aria-describedby={notice}
                        onClick={() => listen()}
                      >
                        <DictationIcon name="mic" />
                      </button>
                    )}
                  </div>
                  <Button
                    disabled={!text.trim()}
                    onClick={() => {
                      if (prompt) input.cancel();
                      check();
                    }}
                  >
                    {exLabels(lang).runCheck}
                  </Button>
                </div>
                {dictating && (
                  <div className="dict-actions text-sm">
                    <span className="text-muted">
                      {ru ? 'Распознано' : 'Recognized'}
                    </span>
                    <button
                      onClick={() => {
                        if (prompt) input.cancel();
                        next(index);
                        update(index, {
                          ...row,
                          voice: undefined,
                          mistake: undefined,
                        });
                      }}
                    >
                      {row.typed
                        ? ru
                          ? 'Вернуть набранное'
                          : 'Restore typed text'
                        : ru
                          ? 'Ввести с клавиатуры'
                          : 'Use keyboard'}
                    </button>
                  </div>
                )}
              </>
            ))}
          {!prompt && row.mistake && (
            <Feedback expected={cue.en} heard={row.mistake} />
          )}
        </>
      )}
    </article>
  );
}
