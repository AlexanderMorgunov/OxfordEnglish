import { useState } from 'react';
import { useExerciseState } from './useExerciseState';
import type { Exercise } from '@/content/schema';
import { Console, Option } from '@/shared/ui';
import { useUiLang } from '@/features/i18n/uiLang';
import { useExerciseAttempt, type ExerciseStatus } from './shared';
import { useShuffledOptions } from '../useShuffledOptions';
import { ExerciseShell } from './ExerciseShell';

type Props = {
  exercise: Extract<Exercise, { type: 'choice' }>;
  onSolved?: () => void;
};

function optionState(
  i: number,
  chosen: number | null,
  correctIndex: number,
  status: ExerciseStatus
) {
  if (status === 'correct' && i === correctIndex) return 'correct' as const;
  if (i === chosen && i !== correctIndex) return 'wrong' as const;
  return 'default' as const;
}

export function ChoiceExercise({ exercise, onSolved }: Props) {
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';
  const [translated, setTranslated] = useState(false);
  const [chosen, setChosen] = useExerciseState(exercise.id, 'chosen', null);
  const attempt = useExerciseAttempt(exercise, onSolved);
  const { status, submit } = attempt;
  const [before, after] = exercise.prompt.split(/_{2,}/);
  // `chosen`/`correctAt` are on-screen positions; `original` maps back to the authored options.
  const { items, correctAt } = useShuffledOptions(exercise.id, exercise.options, exercise.correctIndex);

  const pick = (i: number) => {
    if (status === 'correct') return;
    setChosen(i);
    const original = items[i]?.original ?? -1;
    submit(original === exercise.correctIndex, exercise.options[original] ?? '');
  };

  return (
    <ExerciseShell
      exercise={exercise}
      attempt={attempt}
      ai={{
        prompt: exercise.prompt,
        userAnswer: chosen !== null ? (exercise.options[items[chosen]?.original ?? -1] ?? '') : '',
        correct: exercise.options[exercise.correctIndex] ?? '',
      }}
      feedback={
        status !== 'idle' && (
          <Console status={status === 'correct' ? 'pass' : 'fail'}>
            {status === 'correct'
              ? ru
                ? `✓ верно — правильный ответ: ${exercise.options[exercise.correctIndex]}`
                : `✓ passed — correct answer: ${exercise.options[exercise.correctIndex]}`
              : ru
                ? '✕ не то — продолжайте'
                : '✕ not quite — keep going'}
          </Console>
        )
      }
    >
      <p className="mb-3.5 text-base">
        {before}
        {after !== undefined && <span className="text-faint">____</span>}
        {after}
      </p>
      {exercise.promptRu && (
        <div className="mb-3">
          <button type="button" aria-expanded={translated} onClick={() => setTranslated(!translated)}
            className="min-h-9 text-sm text-teal underline">
            {ru
              ? translated ? 'Скрыть перевод' : 'Показать перевод'
              : translated ? 'Hide Russian translation' : 'Show Russian translation'}
          </button>
          {translated && <p lang="ru" className="text-base text-muted">{exercise.promptRu}</p>}
        </div>
      )}
      <div
        className="flex flex-wrap gap-2"
        onKeyDown={(e) => {
          const n = Number(e.key);
          if (n >= 1 && n <= items.length) pick(n - 1);
        }}
      >
        {items.map((opt, i) => (
          <Option
            key={opt.original}
            disabled={status === 'correct'}
            state={optionState(i, chosen, correctAt, status)}
            onClick={() => pick(i)}
          >
            <span className="text-faint">{i + 1}.</span> {opt.text}
            {translated && exercise.optionsRu && (
              <span lang="ru" className="block text-sm text-muted">{exercise.optionsRu[opt.original]}</span>
            )}
          </Option>
        ))}
      </div>
    </ExerciseShell>
  );
}
