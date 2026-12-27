import { createContext, use } from 'react';
import { packMediaUrl } from './loader';

export const PackMediaBase = createContext<string | Readonly<Record<string, string>> | undefined>(undefined);

export function usePackMediaUrl() {
  const base = use(PackMediaBase);
  return (src: string) => typeof base === 'object' ? base[src] ?? '' : packMediaUrl(src, base);
}
