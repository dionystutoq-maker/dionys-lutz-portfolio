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
 *  - структурированные данные Schema.org: персона, услуги с ценами из конфига, контакт;
 *  - robots.txt и sitemap: домен из конфига, в sitemap — только языковые версии со всеми hreflang;
 *  - корневой редирект и страницу 404.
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
  check(/<title>[^<]+<\/title>/.test(html), `/${locale}/: пустой <title>.`);
  check(
    metaContent(html, 'description') === fillPrices(t.meta.description, locale),
    `/${locale}/: description отличается от словаря (с ценами из конфига).`,
  );

  // --- Open Graph и Twitter: карточка ссылки в Telegram, WhatsApp и соцсетях — на языке страницы, с абсолютными адресами
  const ogImage = `${siteUrl}/og/${locale}.jpg`;
  check(existsSync(join(dist, 'og', `${locale}.jpg`)), `/${locale}/: нет файла dist/og/${locale}.jpg.`);
  check(metaContent(html, 'og:type') === 'website', `/${locale}/: og:type должен быть website.`);
  check(metaContent(html, 'og:site_name') === siteConfig.name, `/${locale}/: og:site_name должен быть «${siteConfig.name}».`);
  check(metaContent(html, 'og:locale') === t.ogLocale, `/${locale}/: og:locale ожидался ${t.ogLocale}, получен ${metaContent(html, 'og:locale')}.`);
  check(metaContent(html, 'og:url') === expectedPath(locale), `/${locale}/: og:url должен совпадать с canonical.`);
  check(metaContent(html, 'og:title') === t.meta.ogTitle, `/${locale}/: og:title отличается от словаря.`);
  check(metaContent(html, 'og:description') === t.meta.ogDescription, `/${locale}/: og:description отличается от словаря.`);
  check(metaContent(html, 'og:image') === ogImage, `/${locale}/: og:image ожидался ${ogImage}, получен ${metaContent(html, 'og:image')}.`);
  check(metaContent(html, 'og:image:alt') === t.meta.ogImageAlt, `/${locale}/: og:image:alt отличается от словаря.`);
  check(metaContent(html, 'twitter:card') === 'summary_large_image', `/${locale}/: twitter:card должен быть summary_large_image.`);
  check(metaContent(html, 'twitter:image') === ogImage, `/${locale}/: twitter:image должен совпадать с og:image.`);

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
  }
}

// --- robots.txt и sitemap: домен из конфига; в sitemap — только языковые версии, каждая со всеми hreflang
const robots = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : '';
check(/^User-agent: \*$/m.test(robots), '/robots.txt: нет директивы «User-agent: *».');
check(/^Allow: \/$/m.test(robots), '/robots.txt: нет директивы «Allow: /».');
check(robots.includes(`Sitemap: ${siteUrl}/sitemap-index.xml`), `/robots.txt: нет строки «Sitemap: ${siteUrl}/sitemap-index.xml».`);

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

// --- Корень: выбор языка
const rootHtml = readFileSync(join(dist, 'index.html'), 'utf8');
check(rootHtml.includes('data-urls='), '/: в корне нет данных для выбора языка.');
check(/location\.replace\(/.test(rootHtml), '/: в корне нет редиректа.');
check(/<noscript><meta http-equiv="refresh"/.test(rootHtml), '/: нет запасного редиректа без JavaScript.');
check(existsSync(join(dist, '404.html')), '/: не собрана страница 404.html.');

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

if (failures.length) {
  console.error('');
  console.error(`ОШИБОК: ${failures.length}`);
  for (const failure of failures) console.error(`  ✘ ${failure}`);
  process.exit(1);
}

console.log('');
console.log('Все проверки пройдены.');
