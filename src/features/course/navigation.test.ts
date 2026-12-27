import { beforeEach, expect, test, vi } from 'vitest';
import { invalidateDataScope } from '@/features/account/dataScope';
import { loadCoursePreferences, useCourseNavigation } from './navigation';

beforeEach(() => useCourseNavigation.getState().reset());

test('browsing and previewing preserve explicit work and stored work', () => {
  const nav = useCourseNavigation.getState();
  nav.openDay('pack', 'intro', 'a');
  nav.viewUnit('next');
  nav.selectDay('next', 'c');
  nav.setExpanded(['A1', 'B2']);
  expect(useCourseNavigation.getState()).toMatchObject({
    work: { packId: 'pack', dayId: 'a' },
    viewedUnitId: 'next',
    selected: { intro: 'a', next: 'c' },
  });
  expect(JSON.parse(localStorage.getItem('oxford-course-work')!)).toEqual({
    packId: 'pack',
    dayId: 'a',
  });
});

test('a new pack starts with independent disclosures and keeps previous browsing positions', () => {
  const nav = useCourseNavigation.getState();
  nav.openDay('old', 'intro', 'a');
  nav.setExpanded([]);
  nav.remember('old', { scroll: 800, focus: 'a' });
  nav.prepare('new');
  expect(useCourseNavigation.getState()).toMatchObject({
    packId: 'new',
    work: { packId: 'old', dayId: 'a' },
    viewedUnitId: null,
    selected: {},
    positions: { old: { scroll: 800, focus: 'a' } },
    expanded: null,
  });
});

test('anonymous adoption keeps course context; account handover erases it', () => {
  useCourseNavigation.getState().openDay('pack', 'intro', 'a');
  invalidateDataScope('adopt-anonymous');
  expect(useCourseNavigation.getState().work?.dayId).toBe('a');
  invalidateDataScope('reset');
  expect(useCourseNavigation.getState()).toMatchObject({
    work: null,
    viewedUnitId: null,
    selected: {},
    expanded: null,
    positions: {},
  });
  expect(localStorage.getItem('oxford-course-work')).toBeNull();
});

test('unavailable storage still allows opening and changing days for this session', () => {
  const write = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('Quota');
    });
  try {
    expect(() =>
      useCourseNavigation.getState().openDay('pack', 'intro', 'a')
    ).not.toThrow();
    expect(useCourseNavigation.getState().work?.dayId).toBe('a');
  } finally {
    write.mockRestore();
  }
});

test('legacy work migrates to an independent saved course anchor', () => {
  localStorage.setItem('oxford-course-work', JSON.stringify({ packId: 'main', dayId: 'a' }));
  expect(loadCoursePreferences()).toEqual({ activePackId: 'main', workByPack: { main: { packId: 'main', dayId: 'a' } } });
});

test('opening or activating another course preserves both anchors and browsing snapshots', () => {
  const nav = useCourseNavigation.getState();
  nav.openDay('main', 'intro', 'a');
  nav.setExpanded(['A1']);
  nav.remember('main-overview', { scroll: 200, focus: 'a' });
  nav.prepare('specialist');
  expect(useCourseNavigation.getState().activePackId).toBe('main');
  nav.openDay('specialist', 'tel', 'b');
  nav.setExpanded(['A2']);
  nav.prepare('main');
  expect(useCourseNavigation.getState()).toMatchObject({ activePackId: 'specialist', expanded: ['A1'], positions: { 'main-overview': { scroll: 200, focus: 'a' } } });
  nav.activateCourse('main');
  expect(useCourseNavigation.getState().work?.dayId).toBe('a');
  expect(loadCoursePreferences()).toEqual({ activePackId: 'main', workByPack: { main: { packId: 'main', dayId: 'a' }, specialist: { packId: 'specialist', dayId: 'b' } } });
  invalidateDataScope('reset');
  expect(loadCoursePreferences()).toEqual({ activePackId: null, workByPack: {} });
});
