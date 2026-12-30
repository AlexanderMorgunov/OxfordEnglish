import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { GRAMMAR_URL, PUBLIC_PACK_BASE } from './loader';

const rules = readFileSync('public/robots.txt', 'utf8').split('\n')
  .map(line => line.trim()).filter(line => /^(Allow|Disallow):/.test(line));

function allowed(path: string) {
  const matches = rules.flatMap(rule => {
    const [type, pattern] = rule.split(': ', 2);
    if (!pattern) return [];
    const expression = pattern.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${expression}`).test(path) ? [{ allow: type === 'Allow', length: pattern.length }] : [];
  }).sort((a, b) => b.length - a.length || Number(b.allow) - Number(a.allow));
  return matches[0]?.allow ?? true;
}

test('public render resources are crawlable for the grammar and both general-course pages', () => {
  for (const path of [GRAMMAR_URL, `${PUBLIC_PACK_BASE}/manifest.json`, `${PUBLIC_PACK_BASE}/course.json`, `${PUBLIC_PACK_BASE}/days/a1.u01.d01.json`]) expect(allowed(path), path).toBe(true);
});

test('private packs and course media stay excluded from crawlers', () => {
  for (const path of ['/packs/english-for-telephoning/bundle.json', '/packs/english-for-telephoning/days/tel-01.d01.json', `${PUBLIC_PACK_BASE}/media/a.mp3`, `${PUBLIC_PACK_BASE}/days/a.png`, '/packs/byoc/course.json']) expect(allowed(path), path).toBe(false);
});
