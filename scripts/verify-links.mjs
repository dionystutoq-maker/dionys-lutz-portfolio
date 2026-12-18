#!/usr/bin/env node
/**
 * Проверка собранного сайта в dist/.
 * Читает HTML каждой языковой версии и сверяет ссылки с конфигом и словарями:
 *  - адресат и текст всех кнопок заказа;
 *  - адреса кнопок демо;
 *  - скриншоты проектов: файл из public/portfolio дошёл до сборки и вставлен с размерами оригинала;
 *  - щенок в 3D: виджет с холстом и кнопками на месте, растровых картинок щенка в сборке нет,
 *    чанк Three.js не подключён к странице заранее (загружается ленивым import());
 *  - прямой контакт и соцсети;
 *  - lang, canonical и hreflang;
 *  - Open Graph и Twitter: карточка ссылки на языке страницы с абсолютными адресами;
 *  - структурированные данные Schema.org: персона, услуги с ценами из конфига, сайт и страница, контакт;
 *  - заголовки: один <h1>, уровни не глубже h3 и без пропусков; у каждой картинки есть alt;
 *  - title и description: не пустые и не длиннее, чем показывают поисковики;
 *  - фавиконки и манифест: файлы дошли до сборки, <head> ссылается на каждый;
 *  - коды подтверждения Google и Яндекса: заданы переменными окружения — есть в <head>, не заданы — тегов нет;
 *  - robots.txt и sitemap: домен из конфига, в sitemap — только языковые версии со всеми hreflang,
 *    датой обновления и приоритетом; в robots.txt — секция Яндекса с Clean-param;
 *  - корневой редирект, страницу 404 и карточку ссылки в корне сайта.
 *
 * Запуск: npm run build && npm run verify
 * Выходной код 0 — все проверки пройдены.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteConfig } from '../src/config/site.ts';
import { normalizeUsername } from '../src/config/validate.ts';
import { translations } from '../src/i18n/index.ts';
import { fillPrices } from '../src/lib/links.ts';
import { screenshotOf } from '../src/lib/portfolio.mjs';
import { FAVICONS, FAVICON_FILES, THEME_COLOR } from '../src/lib/favicons.ts';

/** Длина <title>: больше поисковики обрезают многоточием (латиница и кириллица вместе с именем). */
const TITLE_MAX = 70;
/** Длина meta description: ключевые запросы и цены должны успеть попасть в сниппет. */
const DESCRIPTION_MAX = 200;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
/** Признак Three.js в собранном чанке: имя есть в диагностических сообщениях библиотеки. */
const THREE_MARK = 'THREE.WebGLRenderer';
/** Чанки Three.js в сборке (по содержимому и по имени): страница не должна подгружать их заранее. */
const assetsDir = join(dist, '_astro');
const threeChunks = existsSync(assetsDir)
  ? readdirSync(assetsDir)
      .filter((file) => file.endsWith('.js'))
      .filter((file) => file.startsWith('three.') || readFileSync(join(assetsDir, file), 'utf8').includes(THREE_MARK))
      .map((file) => `/_astro/${file}`)
  : [];

/** Декодирует сущности в значениях атрибутов. */
function decodeEntities(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Все ссылки страницы: адрес, атрибуты data-* и видимый текст. */
function anchors(html) {
  const found = [];
  const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  let match;
  while ((match = pattern.exec(html))) {
    const attrs = match[1];
    const attr = (name) => {
      const hit = new RegExp(`\\s${name}="([^"]*)"`).exec(attrs);
      return hit ? decodeEntities(hit[1]) : undefined;
    };
    const data = {};
    for (const hit of attrs.matchAll(/\s(data-[\w-]+)="([^"]*)"/g)) {
      data[hit[1].replace(/^data-/, '')] = decodeEntities(hit[2]);
    }
    found.push({ href: attr('href'), rel: attr('rel') ?? '', target: attr('target'), data, text: stripTags(match[2]) });
  }
  return found;
}

/** Значение <meta property="key" content="…"> или <meta name="key" …> с раскрытыми сущностями. */
function metaContent(html, key) {
  const hit = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html);
  return hit ? decodeEntities(hit[1]) : undefined;
}

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
  return condition;
}

/** В <head> есть ссылки на все фавиконки и на манифест. */
function checkIcons(html, label) {
  const icons = [
    [FAVICONS.ico, 'favicon.ico'],
    [FAVICONS.svg, 'favicon.svg'],
    [FAVICONS.png48, 'favicon-48.png'],
    [FAVICONS.apple, 'apple-touch-icon.png'],
  ];
  for (const [href, name] of icons) {
    check(
      new RegExp(`<link rel="(?:icon|apple-touch-icon)"[^>]*\\shref="${href}"`).test(html),
      `${label}: в <head> нет ссылки на ${name}.`,
    );
  }
  check(html.includes('<link rel="manifest" href="/manifest.webmanifest"'), `${label}: в <head> нет ссылки на manifest.webmanifest.`);
}

/**
 * Коды подтверждения прав на сайт. Значение приходит из переменной окружения (siteConfig.verification):
 * задано — мета-тег в <head> содержит ровно его, не задано — тега нет.
 */
function checkVerification(html, label) {
  for (const [name, value] of [
    ['google-site-verification', siteConfig.verification.google],
    ['yandex-verification', siteConfig.verification.yandex],
  ]) {
    const tag = new RegExp(`<meta name="${name}" content="([^"]*)"`).exec(html)?.[1];
    check(
      value ? tag === value : tag === undefined,
      `${label}: мета-тег ${name} ${value ? 'должен содержать код из переменной окружения' : 'не нужен, пока переменная окружения не задана'}.`,
    );
  }
}

const owner = normalizeUsername(siteConfig.contact.telegram);
const leadsBot = normalizeUsername(siteConfig.leadsBot.username);
const contactUrl = `https://t.me/${owner}`;
const siteUrl = siteConfig.url.replace(/\/+$/, '');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/ не найден. Сначала выполните: npm run build');
  process.exit(1);
}

const summary = [];
for (const locale of siteConfig.locales) {
  const file = join(dist, locale, 'index.html');
  if (!existsSync(file)) {
    failures.push(`/${locale}/: файл не собран (dist/${locale}/index.html).`);
    continue;
  }
  const html = readFileSync(file, 'utf8');
  const t = translations[locale];
  const links = anchors(html);

  check(html.includes(`<html lang="${locale}"`), `/${locale}/: у <html> нет lang="${locale}".`);

  // --- Кнопки заказа: у каждой ровно одна ссылка, адресат и черновик совпадают с ожидаемыми
  for (const service of siteConfig.services) {
    const buttons = links.filter((link) => link.data.order === service.id);
    const label = `/${locale}/ кнопка заказа «${service.id}»`;
    if (!check(buttons.length === 1, `${label}: найдено ${buttons.length} вместо 1.`)) continue;

    const button = buttons[0];
    const url = new URL(button.href);
    const draft = t.services.items[service.id].draft.replace('{price}', `$${service.priceFrom}`);

    if (leadsBot) {
      check(url.href === `https://t.me/${leadsBot}?start=${service.id}-${locale}`, `${label}: ожидалась ссылка на бота заявок, получено ${url.href}`);
    } else {
      check(url.origin === 'https://t.me' && url.pathname === `/${owner}`, `${label}: ведёт не к @${owner}, а на ${url.origin}${url.pathname}`);
      check(url.searchParams.get('text') === draft, `${label}: текст черновика не совпадает после декодирования.\n    ожидался: ${draft}\n    получен:   ${url.searchParams.get('text')}`);
    }
    check(button.target === '_blank' && /\bnoopener\b/.test(button.rel), `${label}: нужен target="_blank" и rel="noopener".`);
    summary.push({ locale, service: service.id, to: url.pathname.slice(1), text: url.searchParams.get('text') ?? url.searchParams.get('start') });
  }

  // --- Кнопки демо: ровно предоставленные адреса
  for (const project of siteConfig.projects) {
    const buttons = links.filter((link) => link.data.demo === project.id);
    const label = `/${locale}/ кнопка демо «${project.id}»`;
    if (!check(buttons.length === 1, `${label}: найдено ${buttons.length} вместо 1.`)) continue;
    check(buttons[0].href === project.url, `${label}: ожидался ${project.url}, получен ${buttons[0].href}`);
    check(buttons[0].target === '_blank' && /\bnoopener\b/.test(buttons[0].rel), `${label}: нужен target="_blank" и rel="noopener".`);
  }

  // --- Скриншоты: оригинал из public/portfolio дошёл до сборки и вставлен дважды с размерами самого файла —
  // превью в карточке и картинка в окне просмотра. Там же проверяется кнопка перехода в окне просмотра.
  for (const project of siteConfig.projects) {
    const shot = screenshotOf(project);
    const label = `/${locale}/ скриншот «${project.id}»`;
    check(existsSync(join(dist, 'portfolio', project.screenshot)), `${label}: нет файла dist/portfolio/${project.screenshot}.`);

    const tags = [...html.matchAll(/<img\b([^>]*)>/g)]
      .map((match) => match[1])
      .filter((attrs) => new RegExp(`\\ssrc="${shot.src}"`).test(attrs));
    if (!check(tags.length === 2, `${label}: ожидалось 2 <img src="${shot.src}"> (превью и окно просмотра), найдено ${tags.length}.`)) continue;
    check(
      tags.every((attrs) => new RegExp(`\\swidth="${shot.width}"\\sheight="${shot.height}"`).test(attrs)),
      `${label}: у <img> должны быть размеры оригинала ${shot.width}×${shot.height}.`,
    );

    const views = links.filter((link) => link.data['demo-view'] === project.id);
    const viewLabel = `/${locale}/ кнопка проекта в окне просмотра «${project.id}»`;
    if (!check(views.length === 1, `${viewLabel}: найдено ${views.length} вместо 1.`)) continue;
    check(views[0].href === project.url, `${viewLabel}: ожидался ${project.url}, получен ${views[0].href}`);
    check(views[0].target === '_blank' && /\bnoopener\b/.test(views[0].rel), `${viewLabel}: нужен target="_blank" и rel="noopener".`);
  }

  // --- Щенок в 3D: один виджет на странице с холстом, кнопкой силуэта, кнопкой мячика и динамика;
  // растровых puppy.png в сборке больше нет; Three.js лежит отдельным чанком, который страница
  // не подгружает заранее (ни <script src>, ни modulepreload) — он придёт ленивым import().
  const widgets = [...html.matchAll(/<div\b([^>]*\sdata-puppy3d(?:\s|>)[^>]*)>/g)];
  check(widgets.length === 1, `/${locale}/: ожидался 1 виджет щенка data-puppy3d, найдено ${widgets.length}.`);
  check(/\sdata-state="loading"/.test(widgets[0]?.[1] ?? ''), `/${locale}/: у виджета щенка нет data-state="loading".`);
  const controls = [...html.matchAll(/<(?:canvas|button)\b([^>]*)>/g)].map((match) => `${match[1] ?? ''}>`);
  for (const [selector, label] of [
    ['data-puppy3d-canvas', 'холст WebGL'],
    ['data-puppy-hit', 'кнопка силуэта'],
    ['data-ball', 'кнопка мячика'],
    ['data-puppy-sound', 'кнопка динамика'],
  ]) {
    const found = controls.filter((attrs) => new RegExp(`\\s${selector}(?:\\s|=|>)`).test(attrs));
    check(found.length === 1, `/${locale}/: ожидался 1 элемент с ${selector} (${label}), найдено ${found.length}.`);
    if (selector !== 'data-puppy3d-canvas') {
      check(found.every((attrs) => /\saria-label="[^"]+"/.test(attrs)), `/${locale}/: у ${label} (${selector}) нет aria-label.`);
    }
  }
  check(!/puppy(-shadow)?\.png/.test(html), `/${locale}/: в странице осталась растровая картинка щенка.`);
  for (const file of ['puppy.png', 'puppy-shadow.png']) {
    check(!existsSync(join(dist, file)), `/${locale}/: в сборке остался файл dist/${file}.`);
  }
  const eager = [...html.matchAll(/<(?:script|link)\b([^>]*)>/g)]
    .map((match) => match[1] ?? '')
    .filter((attrs) => /\ssrc="|rel="modulepreload"/.test(attrs))
    .join('\n');
  const eagerChunk = threeChunks.filter((file) => eager.includes(file));
  check(eagerChunk.length === 0, `/${locale}/: Three.js (${eagerChunk.join(', ')}) подключён к странице заранее — должен загружаться лениво.`);
  check(threeChunks.length >= 2, `/${locale}/: в сборке нет чанков Three.js (ожидалось минимум два: рендерер и ядро).`);

  // --- Контакты: обычная прямая ссылка и кнопка без черновика
  const direct = links.filter((link) => link.data.contact === 'direct');
  check(direct.length === 1 && direct[0].href === contactUrl, `/${locale}/: прямая ссылка на контакт должна быть ${contactUrl}.`);
  check(direct.length === 1 && direct[0].text === `t.me/${owner}`, `/${locale}/: текст прямой ссылки должен быть t.me/${owner}.`);
  if (direct.length === 1) check(!direct[0].target, `/${locale}/: прямая ссылка должна открываться в той же вкладке.`);
  check(html.includes(`data-contact="telegram"`), `/${locale}/: нет основной кнопки контакта.`);
  for (const social of siteConfig.socials) {
    check(links.some((link) => link.href === social.url), `/${locale}/: нет ссылки ${social.url}`);
  }

  // --- Внутренние ссылки ведут на существующие страницы
  for (const link of links) {
    if (!link.href || /^(https?:|tel:|mailto:)/.test(link.href)) continue;
    const path = link.href.split('#')[0].split('?')[0];
    if (!path) continue;
    const target = path.endsWith('/') ? join(dist, path, 'index.html') : join(dist, path);
    check(existsSync(target), `/${locale}/: внутренняя ссылка ${link.href} ведёт на несуществующий файл.`);
  }

  // --- canonical и hreflang
  const expectedPath = (code) => (siteConfig.url ? `${siteConfig.url.replace(/\/+$/, '')}/${code}/` : `/${code}/`);
  const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
  check(canonical === expectedPath(locale), `/${locale}/: canonical ожидался ${expectedPath(locale)}, получен ${canonical}`);
  for (const code of siteConfig.locales) {
    const alternate = new RegExp(`<link rel="alternate" hreflang="${code}" href="([^"]*)"`).exec(html)?.[1];
    check(alternate === expectedPath(code), `/${locale}/: hreflang="${code}" ожидался ${expectedPath(code)}, получен ${alternate}`);
  }
  const xDefault = /<link rel="alternate" hreflang="x-default" href="([^"]*)"/.exec(html)?.[1];
  check(xDefault === expectedPath(siteConfig.defaultLocale), `/${locale}/: hreflang="x-default" ожидался ${expectedPath(siteConfig.defaultLocale)}, получен ${xDefault}`);
  // --- title и description: из словаря (description — с ценами из конфига), в длину, которую показывают поисковики
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
  const pageDescription = metaContent(html, 'description') ?? '';
  check(title.length > 0 && title.length <= TITLE_MAX, `/${locale}/: длина <title> — ${title.length} символов, допустимо не больше ${TITLE_MAX}.`);
  check(
    pageDescription === fillPrices(t.meta.description, locale),
    `/${locale}/: description отличается от словаря (с ценами из конфига).`,
  );
  check(
    pageDescription.length <= DESCRIPTION_MAX,
    `/${locale}/: длина description — ${pageDescription.length} символов, допустимо не больше ${DESCRIPTION_MAX}.`,
  );

  // --- Заголовки: ровно один <h1>, он открывает страницу, уровни не глубже h3 и не пропускаются
  const headings = [...html.matchAll(/<(h[1-6])\b[^>]*>/g)].map((match) => Number(match[1][1]));
  const h1Count = headings.filter((level) => level === 1).length;
  check(h1Count === 1, `/${locale}/: на странице должен быть ровно один <h1>, найдено ${h1Count}.`);
  check(headings[0] === 1, `/${locale}/: первый заголовок страницы должен быть <h1>.`);
  const tooDeep = headings.findIndex((level) => level > 3);
  check(tooDeep === -1, `/${locale}/: есть заголовок h${headings[tooDeep]} — на странице не должно быть глубже h3.`);
  const skipped = headings.findIndex((level, index) => index > 0 && level > headings[index - 1] + 1);
  check(
    skipped === -1,
    `/${locale}/: заголовок h${headings[skipped]} идёт сразу после h${headings[skipped - 1]} — уровень пропущен.`,
  );

  // --- Картинки: у каждой есть alt (у декоративных — пустой)
  const images = [...html.matchAll(/<img\b[^>]*>/g)].map((match) => match[0]);
  check(images.length > 0, `/${locale}/: на странице нет ни одной картинки.`);
  check(images.every((tag) => /\salt="[^"]*"/.test(tag)), `/${locale}/: есть <img> без атрибута alt.`);

  // --- Фавиконки в <head> и коды подтверждения прав на сайт
  checkIcons(html, `/${locale}/`);
  checkVerification(html, `/${locale}/`);

  // --- Open Graph и Twitter: карточка ссылки в Telegram, WhatsApp и соцсетях — на языке страницы, с абсолютными адресами
  const ogImage = `${siteUrl}/og/${locale}.jpg`;
  check(existsSync(join(dist, 'og', `${locale}.jpg`)), `/${locale}/: нет файла dist/og/${locale}.jpg.`);
  check(metaContent(html, 'og:type') === 'website', `/${locale}/: og:type должен быть website.`);
  check(metaContent(html, 'og:site_name') === siteConfig.name, `/${locale}/: og:site_name должен быть «${siteConfig.name}».`);
  check(metaContent(html, 'og:locale') === t.ogLocale, `/${locale}/: og:locale ожидался ${t.ogLocale}, получен ${metaContent(html, 'og:locale')}.`);
  // Остальные языки сайта перечислены как альтернативные локали — в порядке конфига
  const alternateLocales = [...html.matchAll(/<meta property="og:locale:alternate" content="([^"]*)"/g)].map((match) => match[1]);
  const expectedAlternates = siteConfig.locales.filter((code) => code !== locale).map((code) => translations[code].ogLocale);
  check(
    alternateLocales.join(',') === expectedAlternates.join(','),
    `/${locale}/: og:locale:alternate ожидались «${expectedAlternates.join(', ')}», получены «${alternateLocales.join(', ')}».`,
  );
  check(metaContent(html, 'og:url') === expectedPath(locale), `/${locale}/: og:url должен совпадать с canonical.`);
  check(metaContent(html, 'og:title') === t.meta.ogTitle, `/${locale}/: og:title отличается от словаря.`);
  check(metaContent(html, 'og:description') === t.meta.ogDescription, `/${locale}/: og:description отличается от словаря.`);
  check(metaContent(html, 'og:image') === ogImage, `/${locale}/: og:image ожидался ${ogImage}, получен ${metaContent(html, 'og:image')}.`);
  check(metaContent(html, 'og:image:alt') === t.meta.ogImageAlt, `/${locale}/: og:image:alt отличается от словаря.`);
  check(metaContent(html, 'twitter:card') === 'summary_large_image', `/${locale}/: twitter:card должен быть summary_large_image.`);
  check(metaContent(html, 'twitter:image') === ogImage, `/${locale}/: twitter:image должен совпадать с og:image.`);
  check(metaContent(html, 'twitter:image:alt') === t.meta.ogImageAlt, `/${locale}/: twitter:image:alt отличается от словаря.`);

  // --- Структурированные данные Schema.org: персона, услуги с ценами из конфига, контакты
  let graph = [];
  try {
    graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '')['@graph'] ?? [];
  } catch {
    graph = [];
  }
  const person = graph.find((node) => node['@type'] === 'Person');
  const service = graph.find((node) => node['@type'] === 'ProfessionalService');
  check(
    person?.['@id'] === `${siteUrl}/#person` && person?.name === siteConfig.name,
    `/${locale}/: в JSON-LD нет Person «${siteConfig.name}» с @id ${siteUrl}/#person.`,
  );
  check(person?.jobTitle === t.meta.jobTitle, `/${locale}/: Person.jobTitle в JSON-LD отличается от словаря.`);
  check(person?.url === `${siteUrl}/` && service?.url === `${siteUrl}/`, `/${locale}/: url персоны и услуг в JSON-LD должен быть ${siteUrl}/.`);
  check(
    service?.['@id'] === `${siteUrl}/#service` && service?.inLanguage === locale,
    `/${locale}/: в JSON-LD нет ProfessionalService с inLanguage="${locale}".`,
  );
  check(service?.contactPoint?.url === contactUrl, `/${locale}/: ContactPoint.url в JSON-LD должен быть ${contactUrl}.`);
  const offers = service?.hasOfferCatalog?.itemListElement ?? [];
  check(offers.length === siteConfig.services.length, `/${locale}/: в JSON-LD ${offers.length} услуг вместо ${siteConfig.services.length}.`);
  for (const item of siteConfig.services) {
    const offer = offers.find((entry) => entry?.itemOffered?.name === t.services.items[item.id].name);
    const spec = offer?.priceSpecification;
    const label = `/${locale}/: услуга «${item.id}» в JSON-LD`;
    check(offer?.itemOffered?.['@type'] === 'Service', `${label} должна быть Service.`);
    check(
      spec?.price === item.priceFrom && spec?.priceCurrency === 'USD',
      `${label}: цена должна быть ${item.priceFrom} USD, получено ${spec?.price} ${spec?.priceCurrency}.`,
    );
    check(
      item.unit === 'hour' ? spec?.unitCode === 'HUR' : spec?.unitCode === undefined,
      `${label}: unitCode HUR должен быть только у почасовых услуг.`,
    );
    // Идентификаторы предложения и услуги привязаны к корню сайта: на всех языках это одна сущность
    check(
      offer?.['@id'] === `${siteUrl}/#offer-${item.id}` && offer?.itemOffered?.['@id'] === `${siteUrl}/#service-${item.id}`,
      `${label}: должны быть @id ${siteUrl}/#offer-${item.id} и ${siteUrl}/#service-${item.id}.`,
    );
  }

  // Сайт и страница: у сайта идентификатор общий для языков, у страницы — свой на каждом языке
  const website = graph.find((node) => node['@type'] === 'WebSite');
  const webpage = graph.find((node) => node['@type'] === 'WebPage');
  check(
    website?.['@id'] === `${siteUrl}/#website` && website?.name === siteConfig.name && website?.url === `${siteUrl}/`,
    `/${locale}/: в JSON-LD нет WebSite «${siteConfig.name}» с @id ${siteUrl}/#website.`,
  );
  check(
    webpage?.url === expectedPath(locale) && webpage?.inLanguage === locale && webpage?.name === t.meta.title,
    `/${locale}/: WebPage в JSON-LD должен описывать эту страницу (${expectedPath(locale)}, inLanguage="${locale}").`,
  );
  check(
    webpage?.isPartOf?.['@id'] === `${siteUrl}/#website` && webpage?.about?.['@id'] === `${siteUrl}/#service`,
    `/${locale}/: WebPage в JSON-LD должна ссылаться на WebSite (${siteUrl}/#website) и на услуги (${siteUrl}/#service).`,
  );
  check(
    service?.logo?.url === `${siteUrl}${FAVICONS.png512}`,
    `/${locale}/: logo услуг в JSON-LD должен быть ${siteUrl}${FAVICONS.png512}.`,
  );
  check(
    person?.worksFor?.['@id'] === `${siteUrl}/#service`,
    `/${locale}/: Person в JSON-LD должна ссылаться на услуги (worksFor ${siteUrl}/#service).`,
  );
}

// --- robots.txt: домен из конфига; две секции — общая и Яндекса
const robots = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : '';

/** Секции robots.txt: «User-agent» → список [директива, значение] в нижнем регистре имени директивы. */
function robotsGroups(text) {
  const groups = new Map();
  let current = null;
  for (const raw of text.split('\n')) {
    // Комментарий до конца строки не входит в синтаксис; кодировка — UTF-8, не байты
    const line = raw.replace(/#.*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      current = groups.get(value) ?? [];
      groups.set(value, current);
    } else if (current) {
      current.push([field, value]);
    }
  }
  return groups;
}

const robotsParsed = robotsGroups(robots);
const everyone = robotsParsed.get('*') ?? [];
check(
  everyone.some(([field, value]) => field === 'allow' && value === '/') && !everyone.some(([field]) => field === 'disallow'),
  '/robots.txt: в секции «User-agent: *» нужно «Allow: /» и ни одного Disallow.',
);
// Робот Яндекса читает только свою секцию, когда она есть: в ней повторяется Allow и лежит Clean-param
const yandexRules = robotsParsed.get('Yandex') ?? [];
check(yandexRules.length > 0, '/robots.txt: нет секции «User-agent: Yandex».');
check(
  yandexRules.some(([field, value]) => field === 'allow' && value === '/') && !yandexRules.some(([field]) => field === 'disallow'),
  '/robots.txt: в секции Яндекса нужно «Allow: /» и ни одного Disallow.',
);
const cleanParam = yandexRules.find(([field]) => field === 'clean-param')?.[1] ?? '';
check(
  cleanParam === 'utm_source&utm_medium&utm_campaign&utm_content&utm_term /',
  `/robots.txt: в секции Яндекса ожидалось «Clean-param: utm_source&utm_medium&utm_campaign&utm_content&utm_term /», получено «${cleanParam}».`,
);
// Sitemap — межсекционная директива: ищется в любом месте файла
const sitemapLines = [...robotsParsed.values()].flat().filter(([field]) => field === 'sitemap').map(([, value]) => value);
check(
  sitemapLines.length === 1 && sitemapLines[0] === `${siteUrl}/sitemap-index.xml`,
  `/robots.txt: нужна ровно одна строка «Sitemap: ${siteUrl}/sitemap-index.xml».`,
);

// --- sitemap: только языковые версии, каждая со всеми hreflang, датой обновления и приоритетом
const sitemapIndex = existsSync(join(dist, 'sitemap-index.xml')) ? readFileSync(join(dist, 'sitemap-index.xml'), 'utf8') : '';
check(sitemapIndex.includes(`<loc>${siteUrl}/sitemap-0.xml</loc>`), '/sitemap-index.xml: нет ссылки на sitemap-0.xml.');

const sitemap = existsSync(join(dist, 'sitemap-0.xml')) ? readFileSync(join(dist, 'sitemap-0.xml'), 'utf8') : '';
const occurrences = (needle) => sitemap.split(needle).length - 1;
check(sitemap.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'), '/sitemap-0.xml: нет пространства имён xhtml (hreflang).');
for (const code of siteConfig.locales) {
  check(occurrences(`<loc>${siteUrl}/${code}/</loc>`) === 1, `/sitemap-0.xml: адрес /${code}/ должен встречаться ровно один раз.`);
  for (const other of siteConfig.locales) {
    check(
      occurrences(`<xhtml:link rel="alternate" hreflang="${other}" href="${siteUrl}/${other}/"/>`) === siteConfig.locales.length,
      `/sitemap-0.xml: hreflang="${other}" должен быть у каждого из ${siteConfig.locales.length} адресов.`,
    );
  }
}
check(
  occurrences(`<xhtml:link rel="alternate" hreflang="x-default" href="${siteUrl}/${siteConfig.defaultLocale}/"/>`) === siteConfig.locales.length,
  `/sitemap-0.xml: x-default должен быть у каждого адреса и вести на /${siteConfig.defaultLocale}/.`,
);
check(
  occurrences('<url>') === siteConfig.locales.length,
  `/sitemap-0.xml: ожидалось ${siteConfig.locales.length} адресов (только языковые версии, без корня и 404), найдено ${occurrences('<url>')}.`,
);

// Дата обновления — дата последнего изменения исходников (src/lib/last-modified.mjs), одна на все адреса,
// корректная и не из будущего: поисковики перестают доверять lastmod, если он сдвигается при каждой сборке.
const lastmods = [...sitemap.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map((match) => match[1]);
const lastmodValid = (value) => !Number.isNaN(Date.parse(value)) && Date.parse(value) <= Date.now();
check(
  lastmods.length === siteConfig.locales.length && lastmods.every((value) => value === lastmods[0] && lastmodValid(value)),
  `/sitemap-0.xml: у каждого адреса должна быть одна и та же корректная <lastmod> не позже текущего момента, получено «${lastmods.join(', ')}».`,
);
const priorities = [...sitemap.matchAll(/<priority>([^<]*)<\/priority>/g)].map((match) => match[1]);
check(
  priorities.length === siteConfig.locales.length && priorities.every((value) => Number(value) > 0 && Number(value) <= 1),
  `/sitemap-0.xml: у каждого адреса должен быть <priority> от 0 до 1, получено «${priorities.join(', ')}».`,
);
check(
  lastmods.length > 0 && sitemapIndex.includes(`<lastmod>${lastmods[0]}</lastmod>`),
  '/sitemap-index.xml: <lastmod> индекса должен совпадать с датой адресов в sitemap-0.xml.',
);

// --- Фавиконки и манифест: файлы дошли до сборки, в манифесте — имя из конфига и существующие иконки
for (const file of FAVICON_FILES) {
  check(existsSync(join(dist, file)), `${file}: нет файла в сборке (перегенерируйте: npm run assets:images -- --icons-only).`);
}
let manifest = {};
try {
  manifest = JSON.parse(existsSync(join(dist, 'manifest.webmanifest')) ? readFileSync(join(dist, 'manifest.webmanifest'), 'utf8') : '');
} catch {
  manifest = {};
}
check(
  manifest.name === siteConfig.name && manifest.short_name === siteConfig.name,
  `/manifest.webmanifest: name и short_name должны быть «${siteConfig.name}».`,
);
check(
  manifest.theme_color === THEME_COLOR && manifest.background_color === THEME_COLOR,
  `/manifest.webmanifest: theme_color и background_color должны быть ${THEME_COLOR}.`,
);
check(Array.isArray(manifest.icons) && manifest.icons.length >= 2, '/manifest.webmanifest: нужны иконки 192 и 512 px.');
for (const icon of Array.isArray(manifest.icons) ? manifest.icons : []) {
  check(
    typeof icon.src === 'string' && existsSync(join(dist, icon.src)),
    `/manifest.webmanifest: иконка ${icon?.src} не собрана (нет файла в dist/).`,
  );
}

// --- Корень: выбор языка — и главная страница сайта для внешнего мира
const rootHtml = readFileSync(join(dist, 'index.html'), 'utf8');
check(rootHtml.includes('data-urls='), '/: в корне нет данных для выбора языка.');
check(/location\.replace\(/.test(rootHtml), '/: в корне нет редиректа.');
check(/<noscript><meta http-equiv="refresh"/.test(rootHtml), '/: нет запасного редиректа без JavaScript.');
check(existsSync(join(dist, '404.html')), '/: не собрана страница 404.html.');

// Поисковики ищут фавиконку и коды подтверждения на главной — в корне; мессенджеры делают карточку ссылки
// из корня, когда ему отправляют адрес сайта целиком. Карточка — на языке по умолчанию.
const rootDefault = translations[siteConfig.defaultLocale];
const rootOgImage = `${siteUrl}/og/${siteConfig.defaultLocale}.jpg`;
check(rootHtml.includes(`<html lang="${siteConfig.defaultLocale}"`), `/: у <html> нет lang="${siteConfig.defaultLocale}".`);
check(/<meta name="robots" content="noindex"/.test(rootHtml), '/: корень должен остаться закрытым от индексации (noindex).');
checkIcons(rootHtml, '/');
checkVerification(rootHtml, '/');
check(metaContent(rootHtml, 'og:type') === 'website', '/: og:type должен быть website.');
check(metaContent(rootHtml, 'og:site_name') === siteConfig.name, `/: og:site_name должен быть «${siteConfig.name}».`);
check(metaContent(rootHtml, 'og:locale') === rootDefault.ogLocale, `/: og:locale ожидался ${rootDefault.ogLocale}, получен ${metaContent(rootHtml, 'og:locale')}.`);
check(metaContent(rootHtml, 'og:url') === `${siteUrl}/`, `/: og:url должен быть ${siteUrl}/.`);
check(metaContent(rootHtml, 'og:title') === rootDefault.meta.ogTitle, '/: og:title отличается от словаря языка по умолчанию.');
check(
  metaContent(rootHtml, 'og:description') === rootDefault.meta.ogDescription,
  '/: og:description отличается от словаря языка по умолчанию.',
);
check(metaContent(rootHtml, 'og:image') === rootOgImage, `/: og:image ожидался ${rootOgImage}, получен ${metaContent(rootHtml, 'og:image')}.`);
check(
  metaContent(rootHtml, 'twitter:card') === 'summary_large_image' && metaContent(rootHtml, 'twitter:image') === rootOgImage,
  '/: в корне должна быть Twitter-карточка summary_large_image с той же картинкой.',
);

// --- Отчёт
console.log('');
console.log('Кнопки заказа (получатель и текст черновика после декодирования URL):');
for (const locale of siteConfig.locales) {
  for (const row of summary.filter((item) => item.locale === locale)) {
    console.log(`  /${locale}/  → @${row.to}  [${row.service}]`);
    console.log(`            «${row.text}»`);
  }
}
console.log('');
console.log(`Получатель заявок: @${leadsBot || owner}${leadsBot ? ' (бот заявок из конфига)' : ' — поле leadsBot.username пустое'}`);
console.log(`Домен: ${siteUrl} — canonical, hreflang, Open Graph, robots.txt и sitemap собраны с ним`);
const { google, yandex } = siteConfig.verification;
console.log(
  google || yandex
    ? `Подтверждение прав на сайт: Google — ${google ? 'мета-тег в <head>' : 'код не задан'}; Яндекс — ${yandex ? 'мета-тег в <head>' : 'код не задан'}`
    : 'Подтверждение прав на сайт: коды Google и Яндекса не заданы — мета-тегов в <head> нет',
);
console.log(`Дата обновления в sitemap (lastmod): ${lastmods[0] ?? 'отсутствует'}`);

if (failures.length) {
  console.error('');
  console.error(`ОШИБОК: ${failures.length}`);
  for (const failure of failures) console.error(`  ✘ ${failure}`);
  process.exit(1);
}

console.log('');
console.log('Все проверки пройдены.');
