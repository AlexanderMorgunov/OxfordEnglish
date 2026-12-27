import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { telephoningFixture } from '@/test/telephoningFixture';
import { dayExerciseIds, requiredRoleCalls, roleCallId } from '@/features/progress/completion';
import { useSessionResults } from '@/features/progress/sessionResults';
import { invalidateDataScope } from '@/features/account/dataScope';
import { DaySummary } from './DaySummary';

vi.mock('@/features/analytics/analytics', () => ({ track: vi.fn() }));
vi.mock('@/features/sale/memory', () => ({ queueSaleAfterLesson: vi.fn() }));
vi.mock('@/features/android-install/memory', () => ({ queueAndroidInstall: vi.fn() }));

afterEach(cleanup);

test('the day summary distinguishes finished exercises from a passed call', () => {
  invalidateDataScope();
  const day = telephoningFixture();
  for (const id of dayExerciseIds(day)) useSessionResults.getState().record(id, true, []);
  render(<DaySummary day={day} next={null} requireCorrectAnswers />, { wrapper: MemoryRouter });
  expect(screen.getByText('day summary')).toBeVisible();
  expect(screen.getByText('Not passed')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Complete the call' })).toHaveAttribute('href', '#role-call-tel-01.d01.dialogue');
  act(() => useSessionResults.getState().record(roleCallId(requiredRoleCalls(day)[0]!.id), true, []));
  expect(screen.getByText('day complete')).toBeVisible();
  expect(screen.getByText('✓ Passed')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Complete the call' })).toBeNull();
});
