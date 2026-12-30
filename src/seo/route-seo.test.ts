import { afterEach, expect, test } from 'vitest';
import { legacyTelephoningPath } from '@/features/course/links';
import { applyPageSeo, seoPageFor } from './route-seo';

const before = document.head.innerHTML;
afterEach(() => { document.head.innerHTML = before; });

test.each(['/courses', '/syllabus', '/courses/telephoning', '/games', '/games/lumi-road-of-lights/about', '/android', '/placement'])(
  'the public page %s has its own indexable metadata', path => {
    const page = seoPageFor(path);
    expect(page.index).toBe(true);
    expect(page.url).toBe(`https://dayenglish.ru${path}`);
    expect(page.desc).toBeTruthy();
    expect(page.ldjson).toBeTruthy();
  }
);

test('the old telephoning URL preserves tracking and reader context when redirecting', () => {
  expect(legacyTelephoningPath(new URL('https://dayenglish.ru/syllabus?course=telephoning&from=reader&utm_source=telegram#topics')))
    .toBe('/courses/telephoning?from=reader&utm_source=telegram#topics');
  expect(legacyTelephoningPath(new URL('https://dayenglish.ru/syllabus?from=reader'))).toBeUndefined();
});

test('SPA navigation updates canonical, preview, robots and schema without leaving the previous page metadata', () => {
  applyPageSeo('/courses/telephoning');
  expect(document.title).toContain('English for Telephoning');
  expect(document.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe('https://dayenglish.ru/seo/telephoning.png');
  expect(JSON.parse(document.querySelector('script[data-seo-json]')!.textContent!)['@type']).toBe('Course');
  applyPageSeo('/games/lumi-road-of-lights/about');
  expect(document.title).toContain('Люми');
  expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://dayenglish.ru/games/lumi-road-of-lights/about');
  expect(JSON.parse(document.querySelector('script[data-seo-json]')!.textContent!)['@type']).toBe('VideoGame');
  applyPageSeo('/settings/account');
  expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
  expect(document.querySelector('script[data-seo-json]')).toBeNull();
  expect(seoPageFor('/course/tel-01/day/tel-01.d01').index).toBe(false);
  expect(seoPageFor('/games/lumi-road-of-lights').index).toBe(false);
  expect(seoPageFor('/unknown').index).toBe(false);
  applyPageSeo('/grammar/present-simple');
  expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
  expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://dayenglish.ru/grammar/present-simple');
  expect(document.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
});
