import { getRelativeLocaleUrl } from 'astro:i18n';
import { siteConfig } from '../config/site.ts';

/** Путь языка: '/ru/', '/en/', '/es/'. */
export function localePath(locale: string): string {
  return getRelativeLocaleUrl(locale, '');
}

/** Абсолютный адрес для canonical, hreflang и Open Graph. Пока домен не указан — относительный путь. */
export function absoluteUrl(path: string): string {
  if (!siteConfig.url) {
    return path;
  }
  return new URL(path, `${siteConfig.url.replace(/\/+$/, '')}/`).href;
}
