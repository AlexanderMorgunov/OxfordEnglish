import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { loadCatalog } from '@/features/games/api';
import {
  gameAccessAllowed,
  useGameAvailability,
  useTelephoningAllowed,
} from '@/features/games/availability';
import { isLumiAvailable, lumiAnnouncement } from './lumi';
import { telephoningAnnouncement } from './telephoning';
import { AnnouncementContext } from './model';
import type { Announcement } from './model';

export function ProductAnnouncements({ children }: { children: ReactNode }) {
  const telephoning = useTelephoningAllowed();
  const allowed = useGameAvailability((state) => state.access === 'allowed');
  const epoch = useGameAvailability((state) => state.epoch);
  const [availableEpoch, setAvailableEpoch] = useState<number | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let controller: AbortController | undefined;
    function checkCatalog() {
      if (document.visibilityState === 'hidden' || !gameAccessAllowed()) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void loadCatalog(request.signal).then(
        (games) => {
          if (!request.signal.aborted && gameAccessAllowed()) {
            setAvailableEpoch(games.some(isLumiAvailable) ? epoch : null);
          }
        },
        () => {
          if (!request.signal.aborted) setAvailableEpoch(null);
        }
      );
    }
    checkCatalog();
    window.addEventListener('online', checkCatalog);
    document.addEventListener('visibilitychange', checkCatalog);
    return () => {
      controller?.abort();
      window.removeEventListener('online', checkCatalog);
      document.removeEventListener('visibilitychange', checkCatalog);
    };
  }, [allowed, epoch]);

  const announcements: Announcement[] = [];
  if (telephoning) announcements.push(telephoningAnnouncement);
  if (allowed && gameAccessAllowed() && availableEpoch === epoch) announcements.push(lumiAnnouncement);
  return (
    <AnnouncementContext
      value={announcements}
    >
      {children}
    </AnnouncementContext>
  );
}
