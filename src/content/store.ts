import { pauseFiles, useCourseFiles } from './course-files';
import { create } from 'zustand';
import { loadPublicPack, type LoadedPack } from './loader';
import { localTelephoningPreview, useTelephoningAvailability } from '@/features/games/availability';
import { loadPrivateTelephoningPack } from './private-telephoning';

type ContentState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  pack: LoadedPack | null;
  error: string | null;
  load: () => Promise<void>;
  reset: () => void;
};

function createPackStore(loader: (signal: AbortSignal) => Promise<LoadedPack>) {
  let request: AbortController | undefined;
  return create<ContentState>((set, get) => ({
    status: 'idle',
    pack: null,
    error: null,
    load: async () => {
      const { status } = get();
      if (status === 'loading' || status === 'ready') return;
      const controller = new AbortController();
      request = controller;
      set({ status: 'loading', error: null });
      try {
        const pack = await loader(controller.signal);
        if (!controller.signal.aborted) set({ status: 'ready', pack });
      } catch (e) {
        if (!controller.signal.aborted) set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    },
    reset: () => {
      request?.abort();
      set({ status: 'idle', pack: null, error: null });
    },
  }));
}

export const useContentStore = createPackStore(() => loadPublicPack());
export const TELEPHONING_BASE = '/packs/english-for-telephoning';
export const useTelephoningStore = createPackStore(signal => localTelephoningPreview ? loadPublicPack(TELEPHONING_BASE) : loadPrivateTelephoningPack(signal));
useCourseFiles.subscribe((state, previous) => {
  if (previous.phase === 'ready' && state.phase !== 'ready') useTelephoningStore.getState().reset();
});
useTelephoningAvailability.subscribe((state, previous) => {
  if (state.access === 'denied' || state.access === 'session-changed') pauseFiles();
  if (!localTelephoningPreview && (state.epoch !== previous.epoch || state.access === 'denied' || state.access === 'session-changed')) useTelephoningStore.getState().reset();
});
