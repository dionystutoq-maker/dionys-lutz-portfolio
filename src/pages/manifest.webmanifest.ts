/**
 * Манифест веб-приложения — название, цвета и иконки сайта для браузера и домашнего экрана
 * телефона (Android и Chrome берут их отсюда, когда посетитель добавляет сайт на главный экран).
 * Собирается при сборке из конфига и словарей — как robots.txt. Результат — dist/manifest.webmanifest.
 */
import type { APIRoute } from 'astro';
import { siteConfig } from '../config/site.ts';
import { getTranslation, toLocale } from '../i18n/index.ts';
import { MANIFEST_ICONS, THEME_COLOR } from '../lib/favicons.ts';

export const GET: APIRoute = () => {
  const locale = toLocale(siteConfig.defaultLocale);
  const manifest = {
    name: siteConfig.name,
    short_name: siteConfig.name,
    description: getTranslation(locale).meta.ogDescription,
    // Язык по умолчанию: на остальных сайт сам переключает по выбору посетителя
    lang: locale,
    start_url: '/',
    scope: '/',
    // Сайт остаётся сайтом: ярлык на главном экране открывает его в браузере
    display: 'browser',
    background_color: THEME_COLOR,
    theme_color: THEME_COLOR,
    icons: MANIFEST_ICONS,
  };
  return new Response(`${JSON.stringify(manifest, null, 2)}\n`, {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' },
  });
};
