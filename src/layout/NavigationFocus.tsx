import { useEffect } from 'react';
import {
  NAVIGATION_INSETS_EVENT,
  navigationInsets,
} from '@/shared/lib/navigation-insets';

function visibleArea() {
  const insets = navigationInsets();
  const vp = window.visualViewport;
  const offset = vp?.offsetTop ?? 0;
  const viewportBottom = offset + (vp?.height ?? innerHeight);
  return {
    top: offset + insets.top + 12,
    bottom: viewportBottom - insets.bottom - 12,
    viewportTop: offset,
    viewportBottom,
  };
}

export function NavigationFocus() {
  useEffect(() => {
    let frame = 0;
    let focusScroll: number | null = null;
    let lastArea = visibleArea();
    const reveal = () => {
      frame = 0;
      const requestedAt = focusScroll;
      focusScroll = null;
      const previous = lastArea;
      lastArea = visibleArea();
      const { top, bottom } = lastArea;
      const element = document.activeElement;
      if (
        !(element instanceof HTMLElement) ||
        !element.closest('.app-main') ||
        element.closest(
          'dialog,[role="dialog"],[popover],.rd-reader-header,.rdc-dock'
        )
      )
        return;
      const bounds = element.getBoundingClientRect();
      const fromFocus = requestedAt !== null && (
        requestedAt === window.scrollY ||
        (bounds.bottom > lastArea.viewportTop && bounds.top < lastArea.viewportBottom)
      );
      // A viewport change may cover a visible control. Leave content scrolled
      // away from an old focus target alone when the browser toolbar moves.
      if (!fromFocus && (bounds.top < previous.top || bounds.bottom > previous.bottom)) return;
      if (bounds.height <= 0 || bounds.height > bottom - top) return;
      if (bounds.top < top)
        window.scrollBy({ top: bounds.top - top, behavior: 'instant' });
      else if (bounds.bottom > bottom)
        window.scrollBy({ top: bounds.bottom - bottom, behavior: 'instant' });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
    };
    const onFocus = () => {
      focusScroll = window.scrollY;
      schedule();
    };
    document.addEventListener('focusin', onFocus);
    window.addEventListener(NAVIGATION_INSETS_EVENT, schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener(NAVIGATION_INSETS_EVENT, schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, []);
  return null;
}
