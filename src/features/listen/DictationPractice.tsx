import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useUiLang } from '@/features/i18n/uiLang';
import { VoiceOptions } from '@/features/role-call/VoiceOptions';
import { Button } from '@/shared/ui';
import { Dialog } from '@/shared/ui/Dialog';
import { DictationIcon, DictationRow } from './DictationRow';
import { blankResponse, complete, useIntensity } from './practice';
import type { Cue, Intensity, ResponseState } from './practice';
import { usePhraseInput } from './usePhraseInput';

const modes: Intensity[] = ['free', 'written', 'intensive'];
function ModePicker({
  mode,
  select,
}: {
  mode: Intensity;
  select: (mode: Intensity) => void;
}) {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const id = useId();
  const labels = ru
    ? { free: 'Свободный', written: 'Письменный', intensive: 'Интенсивный' }
    : { free: 'Free', written: 'Written', intensive: 'Intensive' };
  const help = {
    free: ru
      ? 'Напишите или надиктуйте фразу. Перед проверкой ответ можно исправить.'
      : 'Type or dictate each phrase. You can edit it before checking.',
    written: ru
      ? 'Послушайте каждую фразу и напишите её по-английски.'
      : 'Listen to each phrase and type it in English.',
    intensive: ru
      ? 'Сначала напишите фразу правильно, затем повторите её вслух.'
      : 'Write each phrase correctly, then say it aloud.',
  };
  return (
    <fieldset aria-describedby={id}>
      <legend className="font-bold mb-2">
        {ru ? 'Режим диктанта' : 'Dictation mode'}
      </legend>
      <div className="dict-modes">
        {modes.map((item) => (
          <label key={item}>
            <input
              type="radio"
              className="sr-only"
              name={id}
              checked={mode === item}
              onChange={() => select(item)}
            />
            <span>
              <DictationIcon name={item} />
              {labels[item]}
            </span>
          </label>
        ))}
      </div>
      <p id={id} className="text-sm text-muted mt-2">
        {help[mode]}
      </p>
    </fieldset>
  );
}

type Props = {
  courseId: string;
  visible: boolean;
  cues: Cue[];
  playing: number;
  onPlay: (cue: Cue) => void;
};
export function DictationPractice({
  courseId,
  visible,
  cues,
  playing,
  onPlay,
}: Props) {
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';

  const [mode, select] = useIntensity(courseId);
  const [rows, setRows] = useState(() => cues.map(blankResponse));
  const [reset, setReset] = useState(false);
  const input = usePhraseInput(visible, mode);
  const { voice } = input;
  const notice = useId();
  const area = useRef<HTMLDivElement>(null);
  const focus = useRef<string | null>(null);
  const count = rows.filter((row) => complete(row, mode)).length;
  const finished = count === rows.length;
  useLayoutEffect(() => {
    if (!visible) {
      focus.current = null;
      return;
    }
    if (focus.current) {
      const target = area.current?.querySelector<HTMLElement>(focus.current);
      focus.current = null;
      target?.focus();
    }
  });
  const next = (index: number, selector = '[data-next]') => {
    focus.current = '[data-row="' + index + '"] ' + selector;
  };
  function update(index: number, value: ResponseState) {
    setRows((previous) =>
      previous.map((row, i) => (index === i ? value : row))
    );
  }
  function grade(index: number, value: ResponseState) {
    update(index, value);
    if (!complete(value, mode)) {
      next(index);
      return;
    }
    const pending = rows.map((row, i) => i !== index && !complete(row, mode));
    const after = pending.indexOf(true, index + 1);
    const target = after === -1 ? pending.indexOf(true) : after;
    if (target < 0) focus.current = '[data-summary]';
    else next(target, '[data-replay]');
  }
  function changeMode(value: Intensity) {
    input.cancel();
    setRows((previous) =>
      previous.map((row) => ({ ...row, mistake: undefined }))
    );
    select(value);
  }

  return (
    <div hidden={!visible} ref={area} className="dict-practice">
      <div className="dict-heading">
        <h3 className="font-bold text-xl">{ru ? 'Диктант' : 'Dictation'}</h3>
        <div className="text-sm text-muted">
          <span>
            {ru ? 'Готово' : 'Completed'} · {count} / {rows.length}
          </span>
          <div className="dict-meter" aria-hidden="true">
            {rows.map((r, i) => (
              <i
                key={i}
                className={complete(r, mode) ? 'bg-teal' : 'bg-line'}
              />
            ))}
          </div>
        </div>
      </div>
      <ModePicker mode={mode} select={changeMode} />
      {mode !== 'written' && (
        <div className="dict-voice">
          <p id={notice} role="status">
            {voice.busy
              ? ru
                ? 'Проверяем доступность микрофона…'
                : 'Checking speech support…'
              : !voice.ready
                ? ru
                  ? 'Распознавание недоступно. Можно писать или настроить микрофон.'
                  : 'Speech unavailable. Type or set up your microphone.'
                : voice.mode === 'system'
                  ? ru
                    ? 'Системный сервис может отправить голос на сервер.'
                    : 'The system service may send your voice to a server.'
                  : ru
                    ? 'Распознавание на устройстве.'
                    : 'On-device recognition.'}
          </p>
          <details>
            <summary>
              {ru ? 'Настройки микрофона' : 'Microphone settings'}
            </summary>
            <VoiceOptions voice={voice} />
          </details>
        </div>
      )}
      <div className="dict-list">
        {cues.map((cue, index) => (
          <DictationRow
            key={index}
            index={index}
            cue={cue}
            row={rows[index]!}
            playing={playing === index}
            mode={mode}
            input={input}
            notice={notice}
            next={next}
            grade={grade}
            update={update}
            onPlay={onPlay}
          />
        ))}
      </div>
      {finished && (
        <div tabIndex={-1} data-summary className="dict-summary" role="status">
          <strong>{ru ? 'Диктант завершён' : 'Dictation complete'}</strong>
          <p>
            {ru
              ? 'Все фразы пройдены. Продолжайте урок.'
              : 'All phrases complete. Continue the lesson.'}
          </p>
        </div>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          input.cancel();
          setReset(true);
        }}
      >
        {ru ? 'Начать заново' : 'Start again'}
      </Button>
      {reset && (
        <Dialog
          title={ru ? 'Начать заново?' : 'Start again?'}
          onClose={() => setReset(false)}
        >
          <p>
            {ru
              ? 'Ответы этого диктанта будут удалены. Выбранный режим сохранится.'
              : 'This will clear your answers and keep the selected mode.'}
          </p>
          <div className="dict-actions mt-4">
            <Button variant="ghost" onClick={() => setReset(false)}>
              {ru ? 'Отмена' : 'Cancel'}
            </Button>
            <Button
              onClick={() => {
                setRows(cues.map(blankResponse));
                setReset(false);
                next(0, '[data-replay]');
              }}
            >
              {ru ? 'Сбросить ответы' : 'Reset answers'}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
