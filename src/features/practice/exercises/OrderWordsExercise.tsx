import { useExerciseState } from './useExerciseState';
import type { Exercise } from '@/content/schema';
import { Button, Console, Option } from '@/shared/ui';
import { shuffle } from '../shuffle';
import { useUiLang } from '@/features/i18n/uiLang';
import { exLabels } from '@/features/i18n/ui-strings';
import { useExerciseAttempt } from './shared';
import { ExerciseShell } from './ExerciseShell';

type Props = {
  exercise: Extract<Exercise, { type: 'order-words' }>;
  onSolved?: () => void;
};

const arrayEq = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function OrderWordsExercise({ exercise, onSolved }: Props) {
  const lang = useUiLang((s) => s.lang);
  const ru = lang === 'ru';
  const [display] = useExerciseState(exercise.id, 'order', () => shuffle(exercise.tokens.map((_, i) => i)));
  const [picked, setPicked] = useExerciseState(exercise.id, 'picked', []);
  const attempt = useExerciseAttempt(exercise, onSolved);
  const { status, submit } = attempt;

  const pick = (i: number) => {
    if (status === 'correct' || picked.includes(i)) return;
    const next = [...picked, i];
    setPicked(next);
    if (next.length === exercise.tokens.length) {
      submit(
        arrayEq(next.map((k) => exercise.tokens[k]!), exercise.correctOrder.map((k) => exercise.tokens[k]!)),
        next.map((k) => exercise.tokens[k]).join(' ')
      );
    }
  };

  const reset = () => {
    if (status === 'correct') return;
    setPicked([]);
  };

  return (
    <ExerciseShell
      exercise={exercise}
      attempt={attempt}
      ai={{
        prompt: `Put in order: ${exercise.tokens.join(' / ')}`,
        userAnswer: picked.map((k) => exercise.tokens[k]).join(' '),
        correct: exercise.correctOrder.map((k) => exercise.tokens[k]).join(' '),
      }}
      feedback={
        status !== 'idle' && (
          <Console status={status === 'correct' ? 'pass' : 'fail'}>
            {status === 'correct'
              ? ru
                ? '✓ верно — порядок правильный'
                : '✓ passed — correct order'
              : ru
                ? '✕ неверный порядок — сброс и ещё раз'
                : '✕ wrong order — reset and try again'}
          </Console>
        )
      }
    >
      <div className="mb-3.5 min-h-11 rounded-sm border border-line bg-ink px-3 py-2.5 font-mono text-base">
        {picked.length === 0 ? (
          <span className="text-faint">
            {ru ? 'нажимайте слова по порядку…' : 'tap the words in order…'}
          </span>
        ) : (
          picked.map((k) => exercise.tokens[k]).join(' ')
        )}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {display.map((i) => (
          <Option
            key={i}
            disabled={picked.includes(i) || status === 'correct'}
            className={picked.includes(i) ? 'opacity-40' : undefined}
            onClick={() => pick(i)}
          >
            {exercise.tokens[i]}
          </Option>
        ))}
      </div>
      {picked.length > 0 && status !== 'correct' && (
        <Button variant="ghost" size="sm" onClick={reset}>
          {exLabels(lang).reset}
        </Button>
      )}
    </ExerciseShell>
  );
}
