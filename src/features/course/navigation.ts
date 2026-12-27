import { create } from 'zustand';
import { subscribeDataScope } from '@/features/account/dataScope';
import type { WorkingDay } from './model';

const LEGACY_KEY = 'oxford-course-work';
const KEY = 'dayenglish-course-navigation-v2';

type Preferences = {
  activePackId: string | null;
  workByPack: Record<string, WorkingDay>;
};

function validWork(value: unknown): value is WorkingDay {
  return !!value && typeof value === 'object' &&
    'packId' in value && 'dayId' in value &&
    typeof value.packId === 'string' && !!value.packId &&
    typeof value.dayId === 'string' && !!value.dayId;
}

export function loadCoursePreferences(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (stored && typeof stored === 'object' && 'activePackId' in stored && 'workByPack' in stored &&
      (stored.activePackId === null || typeof stored.activePackId === 'string') &&
      stored.workByPack && typeof stored.workByPack === 'object' && !Array.isArray(stored.workByPack)) {
      const workByPack = Object.fromEntries(Object.entries(stored.workByPack)
        .filter((entry): entry is [string, WorkingDay] => validWork(entry[1]) && entry[1].packId === entry[0]));
      return { activePackId: stored.activePackId, workByPack };
    }
  } catch {
    /* The previous version may still contain a usable working day. */
  }
  try {
    const work: unknown = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? 'null');
    if (validWork(work)) return { activePackId: work.packId, workByPack: { [work.packId]: work } };
  } catch {
    /* Storage may be unavailable. */
  }
  return { activePackId: null, workByPack: {} };
}

function persist(preferences: Preferences) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 2, ...preferences }));
    const work = preferences.activePackId ? preferences.workByPack[preferences.activePackId] : null;
    if (work) localStorage.setItem(LEGACY_KEY, JSON.stringify(work));
    else localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* Navigation still works for the current session. */
  }
}

export type BrowsePosition = { scroll: number; focus: string | null };
type BrowseState = {
  viewedUnitId: string | null;
  selected: Record<string, string>;
  expanded: string[] | null;
  expandedTopics: string[] | null;
};
type CourseNavigation = Preferences & BrowseState & {
  work: WorkingDay | null;
  packId: string | null;
  browseByPack: Record<string, BrowseState>;
  positions: Record<string, BrowsePosition>;
  prepare: (packId: string) => void;
  activateCourse: (packId: string) => void;
  openDay: (packId: string, unitId: string, dayId: string) => void;
  viewUnit: (unitId: string) => void;
  selectDay: (unitId: string, dayId: string) => void;
  setExpanded: (levels: string[]) => void;
  setExpandedTopics: (topics: string[]) => void;
  remember: (key: string, position: BrowsePosition) => void;
  reset: () => void;
};
const browseDefaults = (): BrowseState => ({
  viewedUnitId: null,
  selected: {},
  expanded: null,
  expandedTopics: null,
});

const initial = loadCoursePreferences();
export const useCourseNavigation = create<CourseNavigation>((set, get) => ({
  ...browseDefaults(),
  ...initial,
  work: initial.activePackId ? initial.workByPack[initial.activePackId] ?? null : null,
  packId: null,
  browseByPack: {},
  positions: {},
  prepare: (packId) => {
    const state = get();
    if (state.packId === packId) return;
    const { viewedUnitId, selected, expanded, expandedTopics } = state;
    const browseByPack = state.packId
      ? { ...state.browseByPack, [state.packId]: { viewedUnitId, selected, expanded, expandedTopics } }
      : state.browseByPack;
    set({ ...browseDefaults(), ...browseByPack[packId], packId, browseByPack });
  },
  activateCourse: (activePackId) => {
    const current = get();
    if (current.activePackId === activePackId) return;
    const preferences = { activePackId, workByPack: current.workByPack };
    persist(preferences);
    set({ ...preferences, work: preferences.workByPack[activePackId] ?? null });
  },
  openDay: (packId, unitId, dayId) => {
    get().prepare(packId);
    const current = get();
    if (current.activePackId === packId && current.work?.dayId === dayId &&
      current.viewedUnitId === unitId && current.selected[unitId] === dayId) return;
    const work = { packId, dayId };
    const preferences = { activePackId: packId, workByPack: { ...current.workByPack, [packId]: work } };
    persist(preferences);
    set({
      ...preferences,
      work,
      viewedUnitId: unitId,
      selected: { ...current.selected, [unitId]: dayId },
    });
  },
  viewUnit: (viewedUnitId) => set({ viewedUnitId }),
  selectDay: (unitId, dayId) => set((s) => ({ selected: { ...s.selected, [unitId]: dayId } })),
  setExpanded: (expanded) => set({ expanded }),
  setExpandedTopics: (expandedTopics) => set({ expandedTopics }),
  remember: (key, position) => set((s) => ({ positions: { ...s.positions, [key]: position } })),
  reset: () => {
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* The current session still resets. */
    }
    set({ ...browseDefaults(), packId: null, browseByPack: {}, positions: {}, activePackId: null, workByPack: {}, work: null });
  },
}));

subscribeDataScope((change) => {
  if (change === 'reset') useCourseNavigation.getState().reset();
});
