import { use } from 'react';
import { useStore } from 'zustand';
import { getDataOwnerRevision } from '@/features/account/dataScope';
import { ExerciseSessionContext } from './exercises/session';
import type { Section } from '@/content/schema';
import { ProgressBar } from '@/shared/ui';
import { useUiLang } from '@/features/i18n/uiLang';
import { ExerciseView } from './exercises/ExerciseView';

type Props = { section: Extract<Section, { type: 'practice' }> };

export function PracticeSectionView({ section }: Props) {
  const ru = useUiLang((s) => s.lang) === 'ru';
  const session = use(ExerciseSessionContext);
  const solved = useStore(session, state => state.scopeRevision === getDataOwnerRevision()
    ? section.exercises.filter(exercise => state.results[exercise.id]?.solved).length
    : 0);

  return (
    <div className="flex flex-col gap-3.5">
      <ProgressBar
        value={solved}
        max={section.exercises.length}
        label={ru ? 'решено' : 'solved'}
      />
      {section.exercises.map((exercise) => (
        <ExerciseView key={exercise.id} exercise={exercise} />
      ))}
    </div>
  );
}
