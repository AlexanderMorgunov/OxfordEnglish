import type { ReactNode } from 'react';
import type { Speaker } from '@/content/schema';
import { usePackMediaUrl } from '@/content/media-base';
import { tr, useUiLang } from '@/features/i18n/uiLang';
import { PixelImage } from '@/shared/ui';

export function SpeakerTurn({ speaker, children, as: Element = 'div' }: {
  speaker?: Speaker;
  children: ReactNode;
  as?: 'span' | 'div';
}) {
  const mediaUrl = usePackMediaUrl();
  const lang = useUiLang((state) => state.lang);
  if (!speaker) return children;
  const portrait = mediaUrl(speaker.portrait.src);
  return (
    <Element className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-3">
      <span aria-hidden="true" className="relative grid h-11 w-11 place-items-center overflow-hidden rounded-lg bg-surface-2 text-base font-semibold text-muted">
        {speaker.name.slice(0, 1)}
        <PixelImage key={portrait} src={portrait} alt="" width={44} height={44}
          loading="eager" className="absolute inset-0 h-full w-full object-cover bg-surface-2" />
      </span>
      <Element className="min-w-0">
        <span className="block text-sm">
          <strong className="text-content">{speaker.name}</strong>
          {speaker.location && <span className="ml-2 text-muted">{tr(speaker.location, lang)}</span>}
        </span>
        {children}
      </Element>
    </Element>
  );
}
