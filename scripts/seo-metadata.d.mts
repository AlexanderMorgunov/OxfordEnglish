export const ORIGIN: string;
export const DEFAULT_IMAGE: string;
export interface SeoPage {
  title: string;
  desc: string;
  index: boolean;
  url: string;
  image: string;
  ldjson?: Record<string, unknown>;
}
export function loadSeoData(root: string): { pages: Record<string, SeoPage> };
