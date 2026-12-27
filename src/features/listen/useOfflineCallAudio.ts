import { useEffect } from 'react';
import { packMediaUrl } from '@/content/loader';
import type { LoadedPack } from '@/content/loader';
import type { Day } from '@/content/schema';

export function useOfflineCallAudio(day: Day | undefined, base: string, pack: LoadedPack | null) {
  useEffect(() => {
    if (!pack || !('serviceWorker' in navigator) || !('caches' in window)) return;
    const worker = navigator.serviceWorker;
    const abort = new AbortController();
    // A direct first visit can load the entire course before the new worker takes control.
    const warmCourse = () => {
      if (!worker.controller) return;
      const files = ['manifest', 'course', ...Array.from(pack.days.keys(), id => 'days/' + id)];
      for (const file of files) {
        const url = packMediaUrl(file + '.json', base);
        void caches.match(url, { cacheName: 'content-json' }).then(async cached => {
          if (!cached && !abort.signal.aborted) {
            const response = await fetch(url, { signal: abort.signal });
            if (response.ok) await response.arrayBuffer();
          }
        }).catch(() => undefined);
      }
    };
    warmCourse();
    worker.addEventListener('controllerchange', warmCourse);
    window.addEventListener('online', warmCourse);
    return () => {
      abort.abort();
      worker.removeEventListener('controllerchange', warmCourse);
      window.removeEventListener('online', warmCourse);
    };
  }, [pack, base]);

  useEffect(() => {
    if (!day || !('serviceWorker' in navigator)) return;
    const worker = navigator.serviceWorker;
    const abort = new AbortController();
    const clips = day.sections.flatMap((section) => {
      if (section.type === 'listening' || section.type === 'practice') {
        const audio = section.exercises.flatMap(exercise => 'audio' in exercise ? [exercise.audio.src] : []);
        return section.type === 'listening' ? [section.audio.src, ...audio] : audio;
      }
      if (section.type === 'phrase-guide') return section.phrases.map(phrase => phrase.audio.src);
      if (section.type === 'reading') {
        if (section.voicemail) return [section.voicemail.greeting.src, section.voicemail.sample.src];
        const call = section.roleCall;
        const lines = section.blocks.flatMap(block => block.audio ? [block.audio.src] : []);
        if (!call) return lines;
        const signals = [call.ring, call.dial, call.callerPrompt, call.receiverPrompt, call.callback];
        return [...lines, ...signals.map(clip => clip.src), ...call.contacts.map(p => p.portrait.src),
          ...section.blocks.flatMap(b => b.speaker ? [b.speaker.portrait.src] : [])];
      }
      return [];
    });
    // Audio elements request byte ranges. Workbox needs the full response to serve ranges offline.
    const cacheClips = () => {
      if (!worker.controller) return;
      for (const src of new Set(clips)) {
        void fetch(packMediaUrl(src, base), { signal: abort.signal })
          .then((response) => { if (response.ok) return response.arrayBuffer(); })
          .catch(() => undefined);
      }
    };
    cacheClips();
    worker.addEventListener('controllerchange', cacheClips);
    window.addEventListener('online', cacheClips);
    return () => {
      abort.abort();
      worker.removeEventListener('controllerchange', cacheClips);
      window.removeEventListener('online', cacheClips);
    };
  }, [day, base]);
}
