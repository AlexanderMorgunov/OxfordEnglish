import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ORIGIN = 'https://dayenglish.ru';
export const DEFAULT_IMAGE = '/icons/app-512.png';
const SITE = { '@id': `${ORIGIN}/#website` };
const PROVIDER = { '@type': 'Organization', name: 'DayEnglish', url: `${ORIGIN}/` };
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const read = (root, path) => JSON.parse(readFileSync(join(root, path), 'utf8').replace(/^\uFEFF/, ''));
const slug = /^[a-z0-9-]+$/;

export function topicDescription(article) {
  const lead = (article.summary?.ru || '').trim();
  const more = (article.blocks?.[0]?.text?.ru || '').replace(/\s+/g, ' ').trim();
  const full = `${lead} ${more}`.replace(/\s+/g, ' ').trim();
  return full.length > 158 ? `${full.slice(0, 157).trimEnd()}…` : full;
}

function schema(type, page, extra = {}) {
  return { '@context': 'https://schema.org', '@type': type, name: page.title, description: page.desc,
    url: page.url, inLanguage: 'ru', isPartOf: SITE, ...extra };
}

function course(page, name, description, level) {
  return schema('Course', page, { name, description, educationalLevel: level, provider: PROVIDER, isAccessibleForFree: true });
}

export function loadSeoData(root) {
  const publicCatalog = read(root, 'src/seo/public-catalog.json');
  const flat = read(root, 'src/seo/pages.json');
  const grammar = read(root, 'public/packs/dev-english-a2/grammar.json').filter(a => slug.test(a.id));
  const rawCatalog = read(root, 'public/reader/catalog.json');
  const books = (rawCatalog.books || rawCatalog).filter(b => slug.test(b.id));
  books.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.title.localeCompare(b.title));
  const gameRouteIds = read(root, 'public/game-routes.json');
  if (!Array.isArray(gameRouteIds) || gameRouteIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(id) || id.toLowerCase() === 'submit') || new Set(gameRouteIds).size !== gameRouteIds.length) {
    throw new Error('seo: invalid public game route IDs');
  }
  for (const id of gameRouteIds) {
    flat.push({ key: `games/${id}`, index: false, title: id === publicCatalog.lumi.id ? `${publicCatalog.lumi.title} — играть | DayEnglish` : 'Игра | DayEnglish' });
    if (!flat.some(page => page.key === `games/${id}/about`)) flat.push({ key: `games/${id}/about`, index: false, title: 'Об игре | DayEnglish' });
  }
  if (!gameRouteIds.includes(publicCatalog.lumi.id)) throw new Error('seo: published Lumi route is missing');
  const grammarPages = grammar.map(a => ({ key: `grammar/${a.id}`, index: true, title: `${a.title?.ru || a.id} — правила и примеры | DayEnglish`, desc: topicDescription(a) }));
  const bookPages = books.map(b => ({ key: `library/catalog/${b.id}`, index: true,
    title: `${b.title}${b.author ? ` (${b.author})` : ''} — читать на английском | DayEnglish`,
    desc: `Читать «${b.title}»${b.author ? ` (${b.author})` : ''} на английском с переводом слов и фраз, озвучкой и закладками. Уровень ${b.level}. Бесплатно, без регистрации.` }));
  const entries = [...flat, ...grammarPages, ...bookPages];
  const pages = {};
  for (const entry of entries) {
    const path = `/${entry.key}`;
    if (pages[path] || (entry.index && !entry.desc)) throw new Error(`seo: duplicate or incomplete page ${path}`);
    if (entry.key && !/^[a-zA-Z0-9][a-zA-Z0-9/._-]*$/.test(entry.key)) throw new Error(`seo: invalid route ${entry.key}`);
    pages[path] = { title: entry.title, desc: entry.desc || entry.title, index: entry.index,
      url: ORIGIN + (entry.canonical || path), image: ORIGIN + (entry.image || DEFAULT_IMAGE) };
  }
  const home = pages['/'];
  home.ldjson = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', '@id': SITE['@id'], url: `${ORIGIN}/`, name: 'DayEnglish', inLanguage: 'ru' },
    { '@type': 'WebApplication', name: 'DayEnglish', url: `${ORIGIN}/`, applicationCategory: 'EducationalApplication', operatingSystem: 'Web', inLanguage: 'ru', description: home.desc, offers: { '@type': 'Offer', price: '0', priceCurrency: 'RUB' } },
  ] };
  const general = pages['/syllabus'];
  general.ldjson = course(general, 'General English', 'Общий курс английского языка A1–B2.', 'A1–B2');
  const specialist = pages['/courses/telephoning'];
  specialist.ldjson = course(specialist, publicCatalog.telephoning.title, publicCatalog.telephoning.description.ru, publicCatalog.telephoning.level);
  const lumi = pages[`/games/${publicCatalog.lumi.id}/about`];
  lumi.ldjson = schema('VideoGame', lumi, { name: publicCatalog.lumi.title, description: publicCatalog.lumi.description,
    genre: 'Educational puzzle', gamePlatform: 'Web browser', image: lumi.image, isAccessibleForFree: true });
  const lists = [['/courses', ['/syllabus', '/courses/telephoning']], ['/games', [`/games/${publicCatalog.lumi.id}/about`]]];
  for (const [path, children] of lists) {
    const page = pages[path];
    page.ldjson = schema('CollectionPage', page, { mainEntity: { '@type': 'ItemList', itemListElement: children.map((child, i) => ({ '@type': 'ListItem', position: i + 1, url: pages[child].url, name: pages[child].ldjson.name })) } });
  }
  for (const article of grammar) {
    const page = pages[`/grammar/${article.id}`];
    page.ldjson = schema('LearningResource', page, { name: article.title?.ru || article.id, description: (article.summary?.ru || '').trim(), educationalLevel: article.level, learningResourceType: 'Grammar reference', isAccessibleForFree: true, provider: PROVIDER });
  }
  for (const book of books) {
    const page = pages[`/library/catalog/${book.id}`];
    page.ldjson = schema('Book', page, { name: book.title, author: book.author ? { '@type': 'Person', name: book.author } : undefined, inLanguage: 'en', isAccessibleForFree: true });
  }
  for (const page of Object.values(pages)) if (page.index && !page.ldjson) page.ldjson = schema('WebPage', page);
  return { flat, grammar, books, publicCatalog, pages };
}
