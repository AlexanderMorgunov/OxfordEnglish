import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { ORIGIN } from './seo-metadata.mjs';

export function verifySeoBuild(dist, pages) {
  const aliases = readFileSync(join(dist, 'seo-aliases.txt'), 'utf8').trim().split('\n');
  const expectedAliases = Object.keys(pages).filter(path => path !== '/').map(path => path.slice(1));
  assert.deepEqual(aliases, expectedAliases, 'deploy alias inventory');
  assert.equal(new Set(aliases).size, aliases.length);
  const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const expected = Object.entries(pages).filter(([path, page]) => page.index && page.url === ORIGIN + path).map(([, page]) => page.url);
  assert.deepEqual(urls, expected, 'sitemap must contain canonical indexable pages only');
  assert.equal(new Set(urls).size, urls.length);
  for (const [path, page] of Object.entries(pages)) {
    const file = path === '/' ? 'index.html' : `${path.slice(1)}.html`;
    const { window } = new JSDOM(readFileSync(join(dist, file), 'utf8'));
    const doc = window.document;
    try {
      const meta = (selector, attribute = 'content') => {
        const elements = doc.querySelectorAll(selector);
        assert.equal(elements.length, 1, `${path}: ${selector}`);
        return elements[0].getAttribute(attribute);
      };
      assert.equal(doc.title, page.title, path);
      assert.equal(meta('link[rel="canonical"]', 'href'), page.url, path);
      assert.equal(meta('meta[name="description"]'), page.desc, path);
      assert.equal(meta('meta[name="robots"]'), page.index ? 'index, follow' : 'noindex, follow', path);
      assert.equal(meta('meta[property="og:title"]'), page.title, path);
      assert.equal(meta('meta[property="og:description"]'), page.desc, path);
      assert.equal(meta('meta[property="og:url"]'), page.url, path);
      assert.equal(meta('meta[property="og:image"]'), page.image, path);
      assert.equal(meta('meta[name="twitter:title"]'), page.title, path);
      assert.equal(meta('meta[name="twitter:description"]'), page.desc, path);
      assert.equal(meta('meta[name="twitter:image"]'), page.image, path);
      const image = new URL(page.image);
      assert.equal(image.origin, ORIGIN, path);
      assert.ok(existsSync(join(dist, image.pathname.slice(1))), `missing preview image: ${path}`);
      const schema = doc.querySelectorAll('script[data-seo-json]');
      assert.equal(schema.length, page.ldjson ? 1 : 0, `structured data: ${path}`);
      if (page.ldjson) assert.deepEqual(JSON.parse(schema[0].textContent), JSON.parse(JSON.stringify(page.ldjson)), path);
      if (page.index) {
        assert.equal(doc.querySelectorAll('#root h1').length, 1, `missing or repeated heading: ${path}`);
        assert.ok(doc.querySelector('#root')?.textContent?.trim().length > 100, `thin body: ${path}`);
      }
      if (path === '/' || path === '/courses') {
        for (const link of ['/syllabus', '/courses/telephoning', '/games']) assert.ok(doc.querySelector(`#root a[href="${link}"]`), `missing ${link}: ${path}`);
      }
      if (path === '/games') assert.ok(doc.querySelector('#root a[href="/games/lumi-road-of-lights/about"]'));
    } finally { window.close(); }
  }
  assert.equal(existsSync(join(dist, 'packs/english-for-telephoning/bundle.json')), false, 'private bundle must not be in generated web output');
  console.log(`verify-seo: ${urls.length} indexable pages, ${aliases.length} deploy aliases, metadata and schema verified.`);
}
