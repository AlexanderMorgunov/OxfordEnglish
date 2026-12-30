import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

const ORIGIN = 'https://dayenglish.ru';
const DEFAULT_IMAGE = `${ORIGIN}/icons/app-512.png`;

const SEO_PAGES = __SEO_PAGES__;

export function seoPageFor(pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const page = SEO_PAGES[path];
  if (page) return page;
  const title = path.startsWith('/course/') ? 'Учебный день | DayEnglish' : 'DayEnglish';
  return { title, desc: title, index: false, url: ORIGIN + path, image: DEFAULT_IMAGE, ldjson: undefined };
}

function setMeta(attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.append(element);
  }
  element.content = content;
}

export function applyPageSeo(pathname: string) {
  const page = seoPageFor(pathname);
  document.title = page.title;
  setMeta('name', 'description', page.desc);
  setMeta('name', 'robots', page.index ? 'index, follow' : 'noindex, follow');
  setMeta('property', 'og:title', page.title);
  setMeta('property', 'og:description', page.desc);
  setMeta('property', 'og:url', page.url);
  setMeta('property', 'og:image', page.image);
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', page.title);
  setMeta('name', 'twitter:description', page.desc);
  setMeta('name', 'twitter:image', page.image);
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  canonical.href = page.url;
  const previous = document.head.querySelector('script[data-seo-json]');
  if (!page.ldjson) {
    previous?.remove();
  } else {
    const script = previous ?? document.createElement('script');
    script.setAttribute('type', 'application/ld+json');
    script.setAttribute('data-seo-json', '');
    script.textContent = JSON.stringify(page.ldjson).replace(/</g, '\\u003c');
    if (!previous) document.head.append(script);
  }
}

export function useRouteSeo() {
  const { pathname } = useLocation();
  useLayoutEffect(() => { applyPageSeo(pathname); }, [pathname]);
}
