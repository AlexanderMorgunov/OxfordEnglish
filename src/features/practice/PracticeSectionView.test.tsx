import 'fake-indexeddb/auto';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test } from 'vitest';
import { courseDay } from '@/test/courseFixture';
import { createSessionResults } from '@/features/progress/sessionResults';
import { ExerciseSessionContext } from './exercises/session';
import { PracticeSectionView } from './PracticeSectionView';

test('the section meter reflects restored answers and resets on a redo', () => {
  const section = courseDay('demo').sections[0];
  if (section?.type !== 'practice') throw new Error('Missing fixture');
  const session = createSessionResults();
  render(<MemoryRouter><ExerciseSessionContext value={session}>
    <PracticeSectionView section={section} />
  </ExerciseSessionContext></MemoryRouter>);
  const meter = screen.getByRole('progressbar', { name: 'solved' });
  act(() => session.getState().hydrate([{
    id: 'demo.e1', result: { firstCorrect: true, attempts: 1, solved: true, tags: [] },
  }]));
  expect(meter).toHaveAttribute('aria-valuenow', '1');
  act(() => session.getState().reset(['demo.e1']));
  expect(meter).toHaveAttribute('aria-valuenow', '0');
});
