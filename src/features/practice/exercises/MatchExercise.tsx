import { useExerciseState } from './useExerciseState';
import type { Exercise } from '@/content/schema';
import { Button, Console, Option } from '@/shared/ui';
import { shuffle } from '../shuffle';
import { useUiLang } from '@/features/i18n/uiLang';
import { exLabels } from '@/features/i18n/ui-strings';
import { useExerciseAttempt } from './shared';
import { ExerciseShell } from './ExerciseShell';

type Props = {
  exercise: Extract<Exercise, { type: 'match' }>;
  onSolved?: () => void;
};

export function MatchExercise({ exercise, onSolved }: Props) {
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';
  const [rightOrder] = useExerciseState(exercise.id, 'order', () => shuffle(exercise.pairs.map((_, i) => i)));
  const [selectedLeft, setSelectedLeft] = useExerciseState(exercise.id, 'selectedLeft', null);
  const [assign, setAssign] = useExerciseState(exercise.id, 'pairs', {});
  const attempt = useExerciseAttempt(exercise, onSolved);
  const { status, submit } = attempt;

  const usedRight = new Set(Object.values(assign));

  const assignRight = (rightIdx: number) => {
    if (status === 'correct' || selectedLeft === null || usedRight.has(rightIdx))
      return;
    const next = { ...assign, [selectedLeft]: rightIdx };
    setSelectedLeft(null);
    setAssign(next);
    if (Object.keys(next).length === exercise.pairs.length) {
      const allCorrect = exercise.pairs.every((_, i) => next[i] === i);
      submit(
        allCorrect,
        exercise.pairs
          .map((p, i) => `${p.left}=${exercise.pairs[next[i]!]?.right}`)
          .join(', ')
      );
    }
  };

  const reset = () => {
    if (status === 'correct') return;
    setAssign({});
    setSelectedLeft(null);
  };

  return (
    <ExerciseShell
      exercise={exercise}
      attempt={attempt}
      feedback={
        status !== 'idle' && (
          <Console status={status === 'correct' ? 'pass' : 'fail'}>
            {status === 'correct'
              ? ru
                ? '✓ верно — все пары совпали'
                : '✓ passed — all pairs matched'
              : ru
                ? '✕ некоторые пары неверны — сброс и ещё раз'
                : '✕ some pairs are off — reset and try again'}
          </Console>
        )
      }
    >
      <p className="mb-3 text-sm leading-relaxed text-muted">
        {ru
          ? 'Сначала нажмите на вариант слева, затем на его пару справа.'
          : 'Select an item on the left, then its match on the right.'}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          {exercise.pairs.map((pair, i) => (
            <Option
              key={pair.left}
              className="px-2 sm:px-3.5"
              state={selectedLeft === i ? 'chosen' : 'default'}
              disabled={status === 'correct'}
              onClick={() => setSelectedLeft(i)}
            >
              {pair.left}
              {assign[i] !== undefined && (
                <span className="ml-2 text-teal">
                  → {exercise.pairs[assign[i]!]?.right}
                </span>
              )}
            </Option>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          {rightOrder.map((rightIdx) => (
            <Option
              key={exercise.pairs[rightIdx]?.right}
              disabled={usedRight.has(rightIdx) || status === 'correct'}
              className={`px-2 sm:px-3.5 ${usedRight.has(rightIdx) ? 'opacity-40' : ''}`}
              onClick={() => assignRight(rightIdx)}
            >
              {exercise.pairs[rightIdx]?.right}
            </Option>
          ))}
        </div>
      </div>
      {Object.keys(assign).length > 0 && status !== 'correct' && (
        <Button variant="ghost" size="sm" className="mt-3" onClick={reset}>
          {exLabels(lang).reset}
        </Button>
      )}
    </ExerciseShell>
  );
}
