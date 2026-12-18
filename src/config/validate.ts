/**
 * Проверка конфига при сборке.
 * Ошибка здесь означает, что сайт собран с неверными ссылками, поэтому сборка останавливается.
 */
import { screenshotOf } from '../lib/portfolio.mjs';
import { siteConfig } from './site.ts';

/** Telegram: 5–32 символа, латиница, цифры и подчёркивания, начинается с буквы. */
const TELEGRAM_USERNAME = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

/** Параметр `start` для ботов: латиница, цифры, «-» и «_», до 64 символов. */
const START_PAYLOAD = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Код подтверждения из Google Search Console (мета-тег google-site-verification):
 * строка из латиницы, цифр, «-» и «_»; не имя HTML-файла — в переменную вставляют значение content.
 */
const GOOGLE_TOKEN = /^[A-Za-z0-9_-]{16,256}$/;

/** Код подтверждения из Яндекс Вебмастера (мета-тег yandex-verification): ровно 16 шестнадцатеричных цифр. */
const YANDEX_TOKEN = /^[0-9a-f]{16}$/;

/** Убирает @, адрес t.me и пробелы: '@name', 't.me/name', 'https://t.me/name' → 'name'. */
export function normalizeUsername(value: string): string {
  return value
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?t(?:elegram)?\.me\//i, '')
    .replace(/^@/, '')
    .replace(/\/+$/, '');
}

/** Короткий адрес для подписи в обложке: 'https://a.b/c/' → 'a.b/c'. */
export function displayAddress(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    return host + pathname.replace(/\/+$/, '');
  } catch {
    return url;
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`[config] ${message}`);
  }
}

export function validateConfig(): void {
  assert(
    (siteConfig.locales as readonly string[]).includes(siteConfig.defaultLocale),
    `defaultLocale «${siteConfig.defaultLocale}» нет в locales.`,
  );
  assert(
    new Set(siteConfig.locales).size === siteConfig.locales.length,
    'locales содержит повторяющиеся языки.',
  );
  // Из домена собираются canonical, hreflang, Open Graph, sitemap и robots.txt — он обязан быть настоящим адресом.
  assert(
    /^https:\/\/[^\s/?#]+$/.test(siteConfig.url),
    `url «${siteConfig.url}» — ожидается адрес сайта вида https://example.com (без пути и завершающего слеша).`,
  );

  const owner = normalizeUsername(siteConfig.contact.telegram);
  assert(
    TELEGRAM_USERNAME.test(owner),
    `contact.telegram «${siteConfig.contact.telegram}» не похоже на @username в Telegram.`,
  );

  // Портфельные боты из демо никогда не должны получать заявки с сайта.
  const portfolioBots = siteConfig.projects
    .filter((p) => /^https?:\/\/(www\.)?t(?:elegram)?\.me\//i.test(p.url))
    .map((p) => ({ name: p.name, username: normalizeUsername(p.url) }));

  const leadsBot = normalizeUsername(siteConfig.leadsBot.username);
  if (leadsBot) {
    assert(
      TELEGRAM_USERNAME.test(leadsBot),
      `leadsBot.username «${siteConfig.leadsBot.username}» не похоже на @username бота.`,
    );
    assert(
      leadsBot.toLowerCase() !== owner.toLowerCase(),
      `leadsBot.username совпадает с основным контактом @${owner}. Оставьте поле пустым или укажите отдельного бота.`,
    );
    const clash = portfolioBots.find((b) => b.username.toLowerCase() === leadsBot.toLowerCase());
    assert(
      !clash,
      `leadsBot.username @${leadsBot} — это портфельный проект «${clash?.name}». Портфельный бот не может быть получателем заявок.`,
    );
    for (const service of siteConfig.services) {
      const payload = `${service.id}-${siteConfig.locales[0]}`;
      assert(
        START_PAYLOAD.test(payload),
        `id услуги «${service.id}» не подходит для deepl-ссылки бота (нужны латиница, цифры, «-» и «_»).`,
      );
    }
  }

  assert(new Set(siteConfig.projects.map((p) => p.id)).size === siteConfig.projects.length, 'projects: повторяющиеся id.');
  for (const project of siteConfig.projects) {
    let protocol = '';
    try {
      protocol = new URL(project.url).protocol;
    } catch {
      protocol = '';
    }
    assert(protocol === 'https:', `projects.${project.id}: «${project.url}» — ожидается https-адрес.`);

    // Скриншот — настоящий файл из public/portfolio. Без него карточка не собирается.
    screenshotOf(project);
  }

  assert(new Set(siteConfig.services.map((s) => s.id)).size === siteConfig.services.length, 'services: повторяющиеся id.');
  for (const service of siteConfig.services) {
    assert(
      Number.isInteger(service.priceFrom) && service.priceFrom > 0,
      `services.${service.id}: цена должна быть целым положительным числом в USD.`,
    );
  }

  for (const social of siteConfig.socials) {
    assert(/^https:\/\/\S+$/.test(social.url) || /^tel:\+?\d+$/.test(social.url), `socials.${social.id}: неверный адрес.`);
  }

  // Код подтверждения вставляется в атрибут content мета-тега. Пустое значение — переменная не задана,
  // тега в разметке нет. Непустое — одна строка без пробелов, кавычек и угловых скобок: иначе в переменную
  // вставили не код, а весь тег или имя HTML-файла.
  const { google, yandex } = siteConfig.verification;
  assert(
    !google || GOOGLE_TOKEN.test(google),
    `verification.google «${google}» — не похож на код из Google Search Console. Скопируйте только значение атрибута content мета-тега google-site-verification.`,
  );
  assert(
    !yandex || YANDEX_TOKEN.test(yandex),
    `verification.yandex «${yandex}» — не похож на код из Яндекс Вебмастера (16 шестнадцатеричных цифр). Скопируйте только значение атрибута content мета-тега yandex-verification.`,
  );
}

validateConfig();
