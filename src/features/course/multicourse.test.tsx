import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, Link } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { useContentStore, useTelephoningStore } from '@/content/store';
import { useTelephoningAvailability } from '@/features/games/availability';
import type * as Availability from '@/features/games/availability';
import type * as PrivateTelephoning from '@/content/private-telephoning';
import { useCourseFiles } from '@/content/course-files';
import { loadTelephoningMedia } from '@/content/private-telephoning';
import { useLearner } from '@/features/learner/store';
import { courseAttempt, courseDay, coursePack, courseUnit } from '@/test/courseFixture';
import { DashboardPage } from '@/pages/DashboardPage';
import { CoursesPage } from '@/pages/CoursesPage';
import { CourseOverviewPage } from '@/pages/CourseOverviewPage';
import { DayPage } from '@/pages/DayPage';
import { useCourseNavigation } from './navigation';
import { useCourseProgress } from './useCourseProgress';
import { TELEPHONING_PACK_ID } from './useLearningCourses';

const runtime = vi.hoisted(() => ({ native: false }));
vi.mock('./useCourseProgress', () => ({ useCourseProgress: vi.fn() }));
vi.mock('@/features/games/availability', async importOriginal => {
  const original = await importOriginal<typeof Availability>();
  return {
    ...original,
    localTelephoningPreview: false,
    usesCourseDownloads: () => runtime.native,
    useTelephoningAllowed: () => original.useTelephoningAvailability(s => s.access === 'allowed'),
    refreshGameAvailability: vi.fn(async () => undefined),
  };
});
vi.mock('@/content/private-telephoning', async importOriginal => ({
  ...await importOriginal<typeof PrivateTelephoning>(),
  loadTelephoningMediaPaths: vi.fn(async () => ({})),
  loadTelephoningMedia: vi.fn(async () => ({})),
}));

const general = coursePack();
const specialist = coursePack([courseUnit('tel-01', [
  courseDay('tel-01.d01', 'A2'), courseDay('tel-01.d02', 'A2'),
])]);
specialist.manifest.id = TELEPHONING_PACK_ID;
specialist.course.id = TELEPHONING_PACK_ID;

const practice = specialist.days.get('tel-01.d01')!.sections[0];
if (practice?.type === 'practice') practice.exercises.push({
  id: 'tel-01.d01.draft', type: 'gap-fill', instruction: { en: 'Complete the sentence.' },
  tags: [], prompt: 'Can you ___ me?', answers: ['hear'],
});

const progress = {
  status: 'ready' as const,
  attempts: [courseAttempt('a.e1'), courseAttempt('tel-01.d01.e1')],
  due: 18,
  retry: vi.fn(),
};

function allow() {
  useTelephoningAvailability.setState({ access: 'allowed' });
  useTelephoningStore.setState({ pack: specialist, status: 'ready', error: null, load: vi.fn(async () => undefined) });
}
function App({ start = '/' }: { start?: string }) {
  return <MemoryRouter initialEntries={[start]}>
    <nav><Link to="/">Today nav</Link><Link to="/courses">Courses nav</Link></nav>
    <Routes>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/courses" element={<CoursesPage />} />
      <Route path="/syllabus" element={<CourseOverviewPage />} />
      <Route path="/courses/telephoning" element={<CourseOverviewPage />} />
      <Route path="/course/:unitId/day/:dayId" element={<DayPage />} />
    </Routes>
  </MemoryRouter>;
}
function card(title: string) {
  return within(screen.getByRole('heading', { name: title }).closest('article')!);
}

beforeEach(() => {
  runtime.native = false;
  vi.mocked(loadTelephoningMedia).mockClear();
  useCourseNavigation.getState().reset();
  useLearner.setState({ level: null, placementDone: true, recommendedUnitId: 'intro' });
  useContentStore.setState({ pack: general, status: 'ready', error: null, load: vi.fn(async () => undefined) });
  useTelephoningAvailability.setState({ access: 'denied' });
  useTelephoningStore.setState({ status: 'idle', pack: null, load: vi.fn(async () => undefined) });
  vi.mocked(useCourseProgress).mockReturnValue({ ...progress });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

test('Android previews a specialist without requesting the private pack or switching courses', async () => {
  runtime.native = true;
  useCourseFiles.setState({ phase: 'empty' });
  useTelephoningAvailability.setState({ access: 'allowed' });
  render(<App start="/courses" />);
  const phone = card('English for Telephoning');
  expect(phone.getByRole('button', { name: /Download ·/ })).toBeInTheDocument();
  fireEvent.click(phone.getByRole('link', { name: 'Course programme' }));
  expect(await screen.findByText('What you will learn')).toBeInTheDocument();
  expect(useTelephoningStore.getState().load).not.toHaveBeenCalled();
  expect(useCourseNavigation.getState().activePackId).not.toBe(TELEPHONING_PACK_ID);
});

test('web opens a specialist directly without an installation step', () => {
  useTelephoningAvailability.setState({ access: 'allowed' });
  render(<App start="/courses" />);
  const phone = card('English for Telephoning');
  expect(phone.getByRole('link', { name: 'Start course' })).toHaveAttribute('href', '/courses/telephoning?start=1');
  expect(phone.queryByRole('button', { name: /Download/ })).toBeNull();
  expect(useTelephoningStore.getState().load).not.toHaveBeenCalled();
});

test('guests and ordinary accounts see the general course and never request the closed pack', () => {
  render(<App start="/courses" />);
  expect(screen.getByRole('heading', { name: 'General English' })).toBeInTheDocument();
  expect(screen.queryByText('English for Telephoning')).not.toBeInTheDocument();
  expect(screen.queryByText('Specialist courses')).not.toBeInTheDocument();
  expect(useTelephoningStore.getState().load).not.toHaveBeenCalled();
});

test('viewing a programme preserves active work; opening the other lesson sets its own working day', async () => {
  allow();
  useCourseNavigation.getState().openDay(general.manifest.id, 'intro', 'a');
  render(<App start="/courses" />);
  fireEvent.click(card('English for Telephoning').getByRole('link', { name: 'Course programme' }));
  expect(await screen.findByRole('heading', { name: 'English for Telephoning', level: 1 })).toBeInTheDocument();
  expect(useCourseNavigation.getState().activePackId).toBe(general.manifest.id);
  fireEvent.click(screen.getByRole('link', { name: 'Continue day' }));
  expect(await screen.findByRole('heading', { name: 'Day tel-01.d01', level: 1 })).toBeInTheDocument();
  await waitFor(() => expect(useCourseNavigation.getState().activePackId).toBe(TELEPHONING_PACK_ID));
  expect(useCourseNavigation.getState().workByPack[general.manifest.id]?.dayId).toBe('a');
  expect(useCourseNavigation.getState().workByPack[TELEPHONING_PACK_ID]?.dayId).toBe('tel-01.d01');
  fireEvent.click(screen.getByRole('link', { name: 'Today nav' }));
  expect(screen.getByRole('link', { name: 'Continue day' })).toHaveAttribute('href', '/course/tel-01/day/tel-01.d01');
  expect(screen.getByRole('link', { name: 'Review words' })).toHaveAttribute('href', '/review');
  fireEvent.click(screen.getByRole('button', { name: 'Switch course' }));
  const dialog = screen.getByRole('dialog', { name: 'Switch course' });
  fireEvent.click(within(dialog).getByRole('button', { name: /General English/ }));
  expect(screen.getByRole('link', { name: 'Continue day' })).toHaveAttribute('href', '/course/intro/day/a');
  expect(useCourseNavigation.getState().workByPack[TELEPHONING_PACK_ID]?.dayId).toBe('tel-01.d01');
});

test('unknown access preserves the active choice; definitive denial falls back without erasing either anchor', async () => {
  allow();
  useCourseNavigation.getState().openDay(general.manifest.id, 'intro', 'a');
  useCourseNavigation.getState().openDay(TELEPHONING_PACK_ID, 'tel-01', 'tel-01.d02');
  render(<App />);
  act(() => useTelephoningAvailability.setState({ access: 'suspended' }));
  expect(screen.queryByText('English for Telephoning')).not.toBeInTheDocument();
  expect(screen.getByText(/Could not check access/)).toBeInTheDocument();
  expect(useCourseNavigation.getState().activePackId).toBe(TELEPHONING_PACK_ID);
  act(() => useTelephoningAvailability.setState({ access: 'denied' }));
  await waitFor(() => expect(useCourseNavigation.getState().activePackId).toBe(general.manifest.id));
  expect(screen.getByText(/Access to the previous course has changed/)).toBeInTheDocument();
  expect(useCourseNavigation.getState().workByPack[TELEPHONING_PACK_ID]?.dayId).toBe('tel-01.d02');
  act(() => allow());
  expect(screen.getByRole('link', { name: 'Continue day' })).toHaveAttribute('href', '/course/intro/day/a');
  expect(screen.queryByText(/Access to the previous course has changed/)).not.toBeInTheDocument();
});

test('an unfinished course with several partial days offers a choice rather than silently selecting one', () => {
  vi.mocked(useCourseProgress).mockReturnValue({ ...progress, attempts: [courseAttempt('a.e1'), courseAttempt('c.e1')] });
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Choose a day' }));
  const choices = screen.getByRole('dialog', { name: 'What will you continue?' });
  expect(within(choices).getByRole('link', { name: /Day a/ })).toHaveAttribute('href', '/course/intro/day/a');
  expect(within(choices).getByRole('link', { name: /Day c/ })).toHaveAttribute('href', '/course/next/day/c');
  expect(useCourseNavigation.getState().work).toBeNull();
});


test('a lesson keeps the same input and signed media through a temporary access suspension', async () => {
  allow();
  render(<App start="/course/tel-01/day/tel-01.d01" />);
  const answer = await screen.findByRole('textbox');
  fireEvent.change(answer, { target: { value: 'hea' } });
  const epoch = useTelephoningAvailability.getState().epoch;
  expect(loadTelephoningMedia).toHaveBeenCalledTimes(1);
  act(() => useTelephoningAvailability.setState({ access: 'suspended' }));
  expect(screen.getByText('Checking course access…')).toBeInTheDocument();
  expect(answer.closest('[inert]')).toHaveClass('invisible');
  expect(useTelephoningStore.getState().pack).toBe(specialist);
  act(() => useTelephoningAvailability.setState({ access: 'allowed' }));
  expect(screen.getByRole('textbox')).toBe(answer);
  expect(answer).toHaveValue('hea');
  expect(answer.closest('[inert]')).toBeNull();
  expect(loadTelephoningMedia).toHaveBeenCalledTimes(1);
  act(() => useTelephoningAvailability.setState({ access: 'denied', epoch: epoch + 1 }));
  expect(answer).not.toBeInTheDocument();
  expect(useTelephoningStore.getState().pack).toBeNull();
  expect(screen.getByRole('heading', { name: 'Course unavailable' })).toBeInTheDocument();
});

test('a suspended permission cannot open a new protected lesson or survive an account change', async () => {
  allow();
  const epoch = useTelephoningAvailability.getState().epoch;
  useTelephoningAvailability.setState({ access: 'suspended' });
  render(<App start="/course/tel-01/day/tel-01.d01" />);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(loadTelephoningMedia).not.toHaveBeenCalled();
  act(() => useTelephoningAvailability.setState({ access: 'allowed' }));
  const answer = await screen.findByRole('textbox');
  act(() => useTelephoningAvailability.setState({ access: 'loading', epoch: epoch + 1 }));
  expect(answer).not.toBeInTheDocument();
  expect(useTelephoningStore.getState().pack).toBeNull();
  expect(screen.getByText('Checking access…')).toBeInTheDocument();
});