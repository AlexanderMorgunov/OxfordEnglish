/**
 * Publish semantic HTML and per-route metadata for the static Object Storage host.
 * The same metadata inventory is embedded by Vite for SPA/PWA navigation, and generates the
 * sitemap and deploy alias list. Every indexable public route must have a real HTML body and
 * render from crawlable resources. Specialist lesson content remains in the protected pack.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, loadSeoData } from './seo-metadata.mjs';
import { verifySeoBuild } from './verify-seo.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, '..', 'dist');
const PROJECT = join(HERE, '..');
const GRAMMAR_JSON = join(PROJECT, 'public', 'packs', 'dev-english-a2', 'grammar.json');
const CATALOG_JSON = join(PROJECT, 'public', 'reader', 'catalog.json');
const GENERAL_JSON = join(PROJECT, 'public', 'packs', 'dev-english-a2', 'course.json');
const { flat: ROUTES, grammar, books: catalog, publicCatalog, pages } = loadSeoData(PROJECT);
const generalCourse = JSON.parse(readFileSync(GENERAL_JSON, 'utf8'));
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** JSON-LD embedded in <script>: keep it valid JSON but neutralise a stray `</script>` / `<`. */
const jsonld = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

const SHELL = readFileSync(join(DIST, 'index.html'), 'utf8').replace(/<div id="root">[\s\S]*?<\/div>/, '<div id="root"></div>');

const CANON = '<link rel="canonical" href="https://dayenglish.ru/" />';
const OGURL = '<meta property="og:url" content="https://dayenglish.ru/" />';
const ROBOTS = '<meta name="robots" content="index, follow" />';
const ROOT = '<div id="root"></div>';
const TITLE = /<title>[^<]*<\/title>/;
const DESC = /<meta name="description" content="[^"]*" \/>/;
const OGTITLE = /<meta property="og:title" content="[^"]*" \/>/;
const OGDESC = /<meta property="og:description" content="[^"]*" \/>/;

function must(hay, needle, label) {
  if (!hay.includes(needle)) throw new Error(`build-seo: expected ${label} string not found in index.html`);
}
must(SHELL, CANON, 'canonical');
must(SHELL, OGURL, 'og:url');
must(SHELL, ROBOTS, 'robots');
must(SHELL, ROOT, 'root div');
if (!TITLE.test(SHELL) || !DESC.test(SHELL)) throw new Error('build-seo: title/description not found');

/** Clone the shell into a concrete page: per-URL canonical/og/title/description, optional noindex,
 *  optional JSON-LD before </head>, optional prerendered body inside #root. */
function renderPage(page, body) {
  let html = SHELL
    .replace(CANON, `<link rel="canonical" href="${esc(page.url)}" />`)
    .replace(OGURL, `<meta property="og:url" content="${esc(page.url)}" />`)
    .replace(TITLE, `<title>${esc(page.title)}</title>`)
    .replace(DESC, `<meta name="description" content="${esc(page.desc)}" />`)
    .replace(OGTITLE, `<meta property="og:title" content="${esc(page.title)}" />`)
    .replace(OGDESC, `<meta property="og:description" content="${esc(page.desc)}" />`)
    .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${esc(page.image)}" />`)
    .replace(/<meta name="twitter:card" content="[^"]*" \/>/, '<meta name="twitter:card" content="summary_large_image" />')
    .replace(/\s*<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g, '')
    .replace(/\n?\s*<noscript>[\s\S]*?<\/noscript>/, '')
    .replace(/\s*<meta name="twitter:(?:title|description|image)" content="[^"]*" \/>/g, '');
  if (!page.index) html = html.replace(ROBOTS, '<meta name="robots" content="noindex, follow" />');
  const social = `<meta name="twitter:title" content="${esc(page.title)}" />\n  <meta name="twitter:description" content="${esc(page.desc)}" />\n  <meta name="twitter:image" content="${esc(page.image)}" />`;
  const ld = page.ldjson ? `\n  <script type="application/ld+json" data-seo-json>${jsonld(page.ldjson)}</script>` : '';
  html = html.replace('</head>', `  ${social}${ld}\n  </head>`);
  if (body) html = html.replace(ROOT, `<div id="root">${body}</div>`);
  return html;
}

const titleOf = new Map(grammar.map(a => [a.id, a.title?.ru || a.id]));
function paras(text) {
  return String(text || '')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' ').trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('');
}

function topicBody(a) {
  const blocks = (a.blocks || [])
    .map((b) => {
      const ex = (b.examples || [])
        .map((e) => `<li><strong>${esc(e.en)}</strong> — ${esc(e.ru)}</li>`)
        .join('');
      return `<section><h2>${esc(b.heading?.ru || '')}</h2>${paras(b.text?.ru)}${
        ex ? `<ul>${ex}</ul>` : ''
      }</section>`;
    })
    .join('');
  const pit = (a.pitfalls || []).map((p) => `<li>${esc(p.ru)}</li>`).join('');
  const see = (a.seeAlso || [])
    .filter((id) => titleOf.has(id))
    .map((id) => `<li><a href="/grammar/${id}">${esc(titleOf.get(id))}</a></li>`)
    .join('');
  return (
    `<main><nav><a href="/grammar">← Грамматика английского</a></nav>` +
    `<article><h1>${esc(a.title?.ru || '')}</h1><p>${esc(a.summary?.ru || '')}</p>` +
    blocks +
    (pit ? `<section><h2>Частые ошибки</h2><ul>${pit}</ul></section>` : '') +
    (see ? `<nav aria-label="Смотрите также"><h2>Смотрите также</h2><ul>${see}</ul></nav>` : '') +
    `<p><a href="/">Начать учить английский бесплатно →</a></p></article></main>`
  );
}

function bookPreview(entry) {
  if (entry.kind !== 'bundled' || !entry.path) return '';
  try {
    const book = JSON.parse(readFileSync(join(HERE, '..', 'public', entry.path), 'utf8'));
    const text = book.chapters?.[0]?.text || '';
    const ps = text.split(/\n{2,}/).map((p) => p.replace(/\n/g, ' ').trim()).filter(Boolean).slice(0, 2);
    const joined = ps.join(' ');
    const clipped = joined.length > 420 ? `${joined.slice(0, 419).trimEnd()}…` : joined;
    return clipped ? `<h2>Начало книги</h2><p>${esc(clipped)}</p>` : '';
  } catch {
    return '';
  }
}

function bookBody(b) {
  const by = b.author ? `${esc(b.author)} · ` : '';
  return (
    `<main><nav><a href="/library">← Книги на английском</a></nav>` +
    `<article><h1>${esc(b.title)}</h1>` +
    `<p>${by}уровень ${esc(b.level)}</p>` +
    `<p>Читайте «${esc(b.title)}» на английском прямо в браузере: перевод слов и фраз по клику, озвучка и закладки. Бесплатно, без регистрации.</p>` +
    bookPreview(b) +
    (b.license?.sourceUrl
      ? `<p><small>Источник: ${esc(b.license?.attribution || '')} — <a href="${esc(b.license.sourceUrl)}" rel="nofollow">оригинал</a>.</small></p>`
      : '') +
    `</article></main>`
  );
}

const libraryHubBody =
  `<main><h1>Книги на английском для чтения — с переводом</h1>` +
  `<p>Бесплатная читалка: ${catalog.length} книг на английском с переводом слов и фраз по клику, озвучкой и закладками. Можно добавить свою книгу в EPUB, FB2, DOCX или PDF.</p>` +
  `<ul>` +
  catalog
    .map(
      (b) =>
        `<li><a href="/library/catalog/${b.id}">«${esc(b.title)}»${b.author ? ` — ${esc(b.author)}` : ''}</a> · ${esc(b.level)}</li>`
    )
    .join('') +
  `</ul></main>`;

/** The landing's copy as crawlable HTML. Keep in sync with src/pages/AboutPage.tsx — the SPA replaces
 *  this on mount, so it exists purely for search engines and no-JS visitors. */
// The acquirer's moderation checks that the site itself carries contacts, the price, the seller's
// details and the refund procedure. React renders all of that, but a checker that does not run JS would
// see an empty shell — so the four required facts are prerendered here too. Keep in step with
// src/pages/TermsPage.tsx.
const termsBody =
  `<main><h1>Условия оказания услуг и публичная оферта</h1>` +
  `<p>Приложение DayEnglish бесплатно. Платная подписка DayEnglish Pro на 30, 90 или 365 дней открывает функции на основе искусственного интеллекта, не продлевается автоматически и возвращается за неиспользованный период.</p>` +
  `<h2>Услуга и стоимость</h2>` +
  `<ul><li><strong>DayEnglish Pro — действующие цены на <a href="/pro">странице Pro</a>.</strong> За каждые 30 дней включено 10 000 единиц ИИ-запросов. Итоговая сумма и срок показываются перед оплатой.</li>` +
  `<li>Функции на основе ИИ: разбор грамматики предложения, упрощение текста до уровня изучающего, перевод слова с учётом контекста предложения — на ключе Исполнителя, без настройки со стороны Заказчика.</li>` +
  `<li>Синхронизация и резервное копирование: прогресс, словарь и позиции чтения между устройствами, облачная копия, синхронизация файлов книг (до 20 МБ на книгу и до 300 МБ на аккаунт).</li>` +
  `<li>По окончании оплаченного периода синхронизация прекращается, но облачная копия не удаляется — её по-прежнему можно загрузить на устройство.</li>` +
  `<li>Пробный период: 14 дней бесплатно, без привязки карты, бюджет 1 000 единиц (разовый, не обновляется).</li>` +
  `<li>Подписка не продлевается автоматически: по окончании оплаченного периода доступ прекращается, следующий период оплачивается вручную.</li>` +
  `<li>Оплата банковской картой или через СБП, платёжный сервис Robokassa; кассовый чек формирует и направляет платёжный сервис.</li>` +
  `<li>Курс, читалка, интервальные повторения, словарь и справочник грамматики бесплатны и работают без оплаты и без аккаунта, на одном устройстве. Восстановление доступа к аккаунту через приложение-аутентификатор также бесплатно.</li></ul>` +
  `<h2>Отказ от услуги и возврат денежных средств</h2>` +
  `<p>Отказаться можно в любой момент: автоматическое продление не применяется, достаточно не оплачивать следующий период. Возврат за неиспользованную часть оплаченного периода производится по заявлению на morgunowalex@gmail.com с указанием даты и суммы платежа. Срок рассмотрения — 10 рабочих дней; при положительном решении деньги возвращаются тем же способом, которым была произведена оплата, в срок не более 10 рабочих дней. Сумма рассчитывается пропорционально полным дням, оставшимся до конца оплаченного периода. Если платные функции были недоступны по вине Исполнителя, оплата возвращается полностью.</p>` +
  `<h2>Реквизиты Исполнителя</h2>` +
  `<p>Моргунов Александр Сергеевич, самозанятый (плательщик налога на профессиональный доход).<br>` +
  `ИНН: 361302397520<br>` +
  `ОГРН/ОГРНИП: не применимо — Исполнитель является физическим лицом, применяющим специальный налоговый режим «Налог на профессиональный доход».<br>` +
  `Контактный e-mail: <a href="mailto:morgunowalex@gmail.com">morgunowalex@gmail.com</a><br>` +
  `Контактный телефон: +7 995 040-35-70<br>` +
  `Сайт: https://dayenglish.ru</p>` +
  `<p>Полный текст публичной оферты о заключении договора об оказании услуг опубликован на этой странице.</p></main>`;

const aboutBody =
  '<main><h1>Учите английский. Читайте в оригинале.</h1>' +
  '<p>Бесплатные курсы английского A1–B2 и A2–C1, обучающие игры, книги в оригинале и интервальные повторения. Начать можно без аккаунта.</p>' +
  '<h2>От первого правила до своей книги</h2>' +
  '<p><a href="/courses">Каталог курсов английского</a>: <a href="/syllabus">General English A1–B2</a> и <a href="/courses/telephoning">English for Telephoning A2–C1</a> с диалогами, устойчивыми фразами и практикой телефонных звонков. <a href="/games">Обучающие игры</a> помогают применять правила в сюжетных заданиях.</p>' +
  '<p>В <a href="/">учебном пути</a> собраны слова, грамматика, чтение и аудирование. <a href="/grammar">Справочник грамматики</a> доступен отдельно.</p>' +
  '<p>В <a href="/library">библиотеке</a> можно выбрать книгу или добавить свою: EPUB, FB2, DOCX или PDF. Посмотрите значение прямо в тексте и сохраните нужное слово или фразу.</p>' +
  '<p>Сохранённое доступно в <a href="/vocabulary">словаре</a>. В <a href="/review">повторениях</a> откройте ответ и оцените, как вспомнили; следующие повторения подбираются по вашим ответам.</p>' +
  '<h2>Бесплатно и Pro</h2>' +
  '<p>Курс, грамматика, локальные книги, словарь, повторения и локальный прогресс бесплатны. Необязательный <a href="/pro">DayEnglish Pro</a> добавляет AI и синхронизацию. Актуальные условия и доступ к пробному периоду указаны в разделе Pro.</p>' +
  '<h2>Данные и работа офлайн</h2>' +
  '<p>Книги и учебные данные сохраняются на устройстве. Если отдельно включить синхронизацию файлов книг, они загрузятся в облако. Выбранный текст может передаваться внешнему сервису для перевода и AI.</p>' +
  '<p>Заранее загруженные материалы, локальные книги и повторения доступны без сети. Для новых внешних переводов, AI и синхронизации нужно соединение.</p>' +
  '<p><a href="/settings/data">Настройки данных</a> · <a href="/privacy">Конфиденциальность</a> · <a href="/feedback">Обратная связь</a></p>' +
  '<p><a href="/">Открыть учебный путь →</a></p></main>';

// Without a body of their own these two kept the shell's home <noscript>: the home <h1> and the whole
// home pitch, word for word. Two of the six indexable flat pages had no sentence of their own.
const privacyBody =
  `<main><h1>Политика конфиденциальности DayEnglish</h1>` +
  `<p>Коротко: приложение не спрашивает ни почту, ни телефон, а учиться можно вообще без аккаунта. Полный текст — ниже на этой странице.</p>` +
  `<h2>Какие данные мы не собираем</h2>` +
  `<ul><li>Для входа можно выбрать уникальный логин и пароль. Email, телефон и ФИО не требуются. Прежние аккаунты могут пользоваться ключом восстановления.</li>` +
  `<li>Прогресс, словарь и закладки хранятся в браузере на вашем устройстве.</li>` +
  `<li>Импортированные книги остаются на устройстве и никуда не загружаются, пока вы сами не включите синхронизацию.</li></ul>` +
  `<h2>Что происходит с аккаунтом</h2>` +
  `<p>Аккаунт нужен для подписки Pro, серверных ИИ-функций и синхронизации. Данные аккаунта хранятся в России. Удалить аккаунт можно в настройках.</p>` +
  `<p>Анонимную статистику можно выключить в настройках, и браузерный запрет отслеживания мы уважаем.</p>` +
  `<p>Для авторизованных пользователей по умолчанию учитываются активное время и категории учебных действий аккаунта. Содержимое занятий не передаётся. История доступна владельцу сервиса за последние 90 дней. Сбор можно отключить в настройках приватности; учитывается Do Not Track.</p>` +
  `<p><a href="/terms">Условия и публичная оферта</a> · <a href="/">Начать бесплатно</a></p></main>`;

const proBody =
  `<main><h1>DayEnglish Pro — что бесплатно и за что подписка</h1>` +
  `<p>Курс, читалка, повторения и словарь бесплатны и останутся бесплатными. Подписка оплачивает серверы и ключ ИИ — она не запирает учёбу.</p>` +
  `<h2>Бесплатно всегда</h2>` +
  `<ul><li><a href="/syllabus">General English A1–B2</a> с упражнениями, чтением и аудированием, <a href="/courses/telephoning">English for Telephoning A2–C1</a> с интерактивными звонками и <a href="/games">обучающие игры</a> на сайте.</li>` +
  `<li><a href="/library">Читалка</a>: свои книги в EPUB, FB2, DOCX и PDF плюс встроенный каталог, перевод слов по клику.</li>` +
  `<li>Интервальные повторения по алгоритму FSRS и личный словарь.</li>` +
  `<li><a href="/grammar">Справочник грамматики</a> с объяснениями на русском.</li>` +
  `<li>Заранее загруженные материалы, локальные книги и повторения доступны без сети. Для новых внешних переводов, свободных звонков с ИИ и синхронизации нужно соединение.</li></ul>` +
  `<h2>Что даёт подписка</h2>` +
  `<ul><li>Разборы на основе ИИ без своего ключа и без VPN: перевод слова с учётом контекста, упрощение сложного предложения, объяснение грамматики.</li>` +
  `<li>Свободные разговоры с ИИ по ситуациям телефонного курса, с ответами собеседника и разбором ошибок после звонка.</li><li>Синхронизация прогресса, словаря, закладок и позиций чтения между устройствами.</li>` +
  `<li>Резервная копия в облаке, включая файлы загруженных книг.</li></ul>` +
  `<p>Для некоторых разборов можно настроить собственный ключ ИИ. Свободные звонки с ИИ и синхронизация доступны с Pro или в пробный период.</p>` +
  `<p><a href="/terms">Условия и публичная оферта</a> · <a href="/about">Подробнее о приложении</a></p></main>`;

// /grammar hub body: h1 + the full crawlable topic link list (internal-linking is the point).
const hubBody =
  `<main><h1>Грамматика английского языка</h1>` +
  `<p>Справочник грамматики английского с примерами и переводом на русский — ${grammar.length} тем с объяснениями на русском, бесплатно и без регистрации.</p>` +
  `<ul>` +
  grammar
    .map((a) => `<li><a href="/grammar/${a.id}">${esc(a.title?.ru || a.id)}</a> — ${esc(a.summary?.ru || '')}</li>`)
    .join('') +
  `</ul></main>`;

const coursesBody = `<main><h1>Курсы английского языка онлайн</h1>` +
  `<p>Выберите бесплатную программу для своей цели. Курсы можно проходить отдельно, в своём темпе, без регистрации.</p>` +
  `<section><h2><a href="/syllabus">General English — общий английский A1–B2</a></h2><p>36 тем и 213 учебных дней: грамматика, лексика, чтение, аудирование и практика общения. <a href="/placement">Стартовый тест</a> поможет выбрать тему.</p></section>` +
  `<section><h2><a href="/courses/telephoning">English for Telephoning — телефонные разговоры A2–C1</a></h2><p>${esc(publicCatalog.telephoning.description.ru)} 30 тем, 90 учебных дней.</p></section>` +
  `<p><a href="/games">Игры для изучения английского</a> · <a href="/grammar">Справочник грамматики</a> · <a href="/library">Книги с переводом</a></p></main>`;

const generalBody = `<main><nav><a href="/courses">Все курсы английского</a></nav><h1>General English — общий английский A1–B2</h1>` +
  `<p>Бесплатный курс из ${generalCourse.units.length} тем и ${generalCourse.units.reduce((sum, unit) => sum + unit.dayIds.length, 0)} учебных дней. Изучайте слова и грамматику, читайте, слушайте диалоги и выполняйте упражнения. Новым ученикам поможет <a href="/placement">стартовый тест по английскому</a>.</p>` +
  `<h2>Темы программы</h2><ul>${generalCourse.units.map(unit => `<li>${esc(unit.title?.ru || unit.title?.en || unit.id)} — ${unit.dayIds.length} занятий</li>`).join('')}</ul>` +
  `<p><a href="/grammar">Грамматика английского</a> · <a href="/courses/telephoning">Курс телефонных разговоров</a> · <a href="/courses">Все курсы</a></p></main>`;

const tel = publicCatalog.telephoning;
const telephoningBody = `<main><nav><a href="/courses">Все курсы английского</a></nav><h1>${esc(tel.title)} — телефонные разговоры на английском</h1>` +
  `<p>${esc(tel.description.ru)} Уровни ${esc(tel.level)}, ${tel.topics} тем, ${tel.days} учебных дней.</p>` +
  `<img src="/seo/telephoning.png" alt="Телефон на рабочем столе — иллюстрация курса English for Telephoning" width="1200" height="630">` +
  `<h2>Как устроены занятия</h2><p>${esc(tel.practice.ru)}</p>` +
  `<h2>Чему вы научитесь</h2><ul>${tel.outcomes.map(outcome => `<li>${esc(outcome)}</li>`).join('')}</ul>` +
  `<p>Список уроков и интерактивная практика открываются в приложении. Для свободных разговоров с ИИ доступны <a href="/pro">Pro и пробный период</a>.</p><p><a href="/syllabus">Общий курс английского</a> · <a href="/courses">Все курсы</a></p></main>`;

const lumi = publicCatalog.lumi;
const lumiPath = `/games/${lumi.id}/about`;
const gamesBody = `<main><h1>Игры для изучения английского языка онлайн</h1>` +
  `<p>Практикуйте английскую грамматику и лексику в сюжетных играх и головоломках: изучите правило и примените его в игровой ситуации.</p>` +
  `<section><h2><a href="${lumiPath}">${esc(lumi.title)}</a></h2><p>${esc(lumi.description)} Три открытые главы, русский язык пояснений, управление с клавиатуры или касаниями.</p><img src="/seo/lumi.png" alt="Долина огней из игры Люми" width="1200" height="630"></section>` +
  `<p><a href="/courses">Курсы английского</a> · <a href="/grammar">Справочник грамматики</a></p></main>`;
const lumiBody = `<main><nav><a href="/games">Все игры для изучения английского</a></nav><h1>${esc(lumi.title)}</h1>` +
  `<p>${esc(lumi.description)}</p><img src="/seo/lumi.png" alt="Долина огней: лес, река и маяк из игры Люми" width="1200" height="630">` +
  `<h2>Что будете практиковать</h2><ol>${lumi.chapters.map(chapter => `<li><strong>${esc(chapter.title)}</strong> — ${esc(chapter.description)}</li>`).join('')}</ol>` +
  `<p>Все три главы доступны бесплатно. Игра работает в браузере на компьютере и телефоне, управление — клавиатурой или касаниями.</p><p><a href="/games/${lumi.id}">Играть в «${esc(lumi.title)}»</a> · <a href="/games">Все игры</a> · <a href="/grammar">Грамматика английского</a></p></main>`;
const androidBody = `<main><h1>DayEnglish для Android</h1><p>Установите приложение из RuStore. Основной курс английского A1–B2, грамматика, чтение книг, словарь и интервальные повторения доступны бесплатно. Заранее загруженные материалы и локальные книги доступны без сети.</p>` +
  `<p><a href="https://www.rustore.ru/catalog/app/ru.dayenglish.app">Скачать DayEnglish в RuStore</a></p><h2>Как начать</h2><p>Откройте приложение и выберите тему курса или пройдите стартовую диагностику. На компьютере и iPhone можно учиться в браузере.</p><p><a href="/courses">Курсы на сайте</a> · <a href="/about">Возможности DayEnglish</a> · <a href="/pro">Что даёт Pro</a></p></main>`;
const placementBody = `<main><h1>Тест на уровень английского языка</h1><p>Бесплатная стартовая диагностика поможет определить, с какой темы общего курса DayEnglish начать занятия. Ответьте на задания по основам, A2 и переходу к B1. Результат подскажет подходящую тему для обучения.</p><p>Тест служит рекомендацией учебного маршрута. <a href="/syllabus">Посмотреть программу General English A1–B2</a> · <a href="/courses">Все курсы</a></p></main>`;
const homeBody = `<main><h1>DayEnglish — учите английский язык бесплатно</h1><p>Курсы английского, интерактивные звонки и игры, чтение книг с переводом, грамматика и интервальные повторения. Начните без регистрации.</p>` +
  `<h2>Курсы английского онлайн</h2><ul><li><a href="/syllabus">General English A1–B2</a> — общий английский с нуля.</li><li><a href="/courses/telephoning">English for Telephoning A2–C1</a> — 90 учебных дней для телефонных разговоров.</li><li><a href="/placement">Стартовый тест на уровень английского</a>.</li></ul><p><a href="/courses">Все курсы английского</a></p>` +
  `<h2>Другие способы практики</h2><ul><li><a href="/games">Игры для изучения английского</a> — сюжетные задания по грамматике.</li><li><a href="/library">Книги на английском с переводом</a> — читайте и сохраняйте новые слова.</li><li><a href="/grammar">Справочник грамматики</a> с объяснениями на русском.</li></ul>` +
  `<p>Заранее загруженные материалы основного курса, локальные книги и повторения доступны без сети. <a href="/pro">DayEnglish Pro</a> добавляет свободные звонки с ИИ, разборы и синхронизацию. <a href="/android">Приложение для Android в RuStore</a> · <a href="/about">Подробнее о DayEnglish</a>.</p></main>`;

const flatBodies = {
  '/': homeBody, '/terms': termsBody, '/about': aboutBody, '/privacy': privacyBody, '/pro': proBody,
  '/grammar': hubBody, '/library': libraryHubBody, '/courses': coursesBody, '/syllabus': generalBody,
  '/courses/telephoning': telephoningBody, '/games': gamesBody, [lumiPath]: lumiBody,
  '/android': androidBody, '/placement': placementBody,
};
const bodies = { ...flatBodies,
  ...Object.fromEntries(grammar.map(a => [`/grammar/${a.id}`, topicBody(a)])),
  ...Object.fromEntries(catalog.map(b => [`/library/catalog/${b.id}`, bookBody(b)])),
};
const aliases = [];
for (const [path, page] of Object.entries(pages)) {
  if (page.index && !bodies[path]) throw new Error(`build-seo: no body for indexable page ${path}`);
  const out = join(DIST, path === '/' ? 'index.html' : `${path.slice(1)}.html`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, renderPage(page, bodies[path]));
  if (path !== '/') aliases.push(path.slice(1));
}
writeFileSync(join(DIST, 'seo-aliases.txt'), aliases.join('\n') + '\n');
for (const image of ['/seo/telephoning.png', '/seo/lumi.png']) statSync(join(DIST, image));

// ── Sitemap: canonical indexable pages only ────────────────────────────────────────────────────
/**
 * When the source behind a URL last changed, as a date.
 *
 * Was `new Date()` for all 83 URLs, so every deploy claimed every page had just changed — including the
 * ones untouched for weeks. A sitemap that cries wolf stops being a crawl signal at all.
 *
 * The last commit that touched the file, not its mtime: CI clones fresh, so mtime is checkout time and
 * would put today's date on everything again. Falls back to mtime, then to today, so a build outside a
 * git work tree still produces a valid sitemap.
 */
function sourceDate(file) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], {
      cwd: join(HERE, '..'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // no git, or a shallow clone with no commit touching this file
  }
  try {
    return statSync(file).mtime.toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

const SHELL_SRC = join(HERE, '..', 'index.html');
const SELF = fileURLToPath(import.meta.url);
// Flat pages and the home copy are authored here and in the shell, so the newer of the two is when
// their text last changed.
const flatDate = [sourceDate(SELF), sourceDate(SHELL_SRC), sourceDate(join(PROJECT, 'src/seo/pages.json')), sourceDate(join(PROJECT, 'src/seo/public-catalog.json'))].sort().pop();
const grammarDate = sourceDate(GRAMMAR_JSON);
const catalogDate = sourceDate(CATALOG_JSON);

const urls = Object.entries(pages).filter(([path, page]) => page.index && page.url === ORIGIN + path).map(([path, page]) => ({
  loc: page.url,
  lastmod: path.startsWith('/grammar/') ? grammarDate : path.startsWith('/library/catalog/') ? catalogDate : flatDate,
}));
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`;
writeFileSync(join(DIST, 'sitemap.xml'), sitemap);
console.log(`build-seo: wrote ${ROUTES.length} flat routes, ${grammar.length} grammar topics, ${catalog.length} books; ${urls.length} canonical URLs, ${aliases.length} aliases.`);
verifySeoBuild(DIST, pages);
