import { isNativePlatform } from '@/shared/lib/platform';
import { useEffect, useState } from 'react';
import { loadTelephoningMediaPaths } from '@/content/private-telephoning';
import { TELEPHONING_BASE } from '@/content/store';
import { localTelephoningPreview } from '@/features/games/availability';

const originals = import.meta.glob<string>('../../assets/courses/telephoning-topics/*.png', {
  eager: true, query: '?url', import: 'default',
});
const privateArt: Record<string, string> = {
  'tel-02': 'media/images/meeting.png',
  'tel-03': 'media/images/bridge.png',
  'tel-04': 'media/images/hotel-reception.png',
  'tel-07': 'media/images/workshop-registration.png',
  'tel-10': 'media/images/cafe.png',
  'tel-11': 'media/images/restaurant-bookings.png',
  'tel-13': 'media/images/market.png',
  'tel-14': 'media/images/shop-counter.png',
  'tel-15': 'media/images/delivery-lobby.png',
  'tel-16': 'media/images/support-desk.png',
  'tel-18': 'media/images/service-counter.png',
  'tel-22': 'media/images/conference-room.png',
};

export function useTelephoningTopicArt(ready: boolean) {
  const [signed, setSigned] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!ready || localTelephoningPreview) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      void loadTelephoningMediaPaths(Object.values(privateArt), controller.signal).then(urls => {
        if (controller.signal.aborted) return;
        setSigned(urls);
        if (!isNativePlatform()) timer = setTimeout(refresh, 40 * 60_000);
      }, () => {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 60_000);
      });
    };
    refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [ready]);

  return (unitId: string) => {
    const original = originals[`../../assets/courses/telephoning-topics/${unitId}.png`];
    const path = privateArt[unitId];
    return original ?? (path ? localTelephoningPreview ? `${TELEPHONING_BASE}/${path}` : signed[path] : undefined);
  };
}
