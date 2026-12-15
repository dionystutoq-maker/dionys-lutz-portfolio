import { siteConfig } from '../config/site.ts';
import type { Locale } from '../config/site.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { ru } from './ru.ts';
import type { Translation } from './types.ts';

/**
 * Словари всех языков. Тип Record<Locale, Translation> не даст добавить язык в конфиг
 * без словаря — и наоборот.
 */
export const translations: Record<Locale, Translation> = { ru, en, es };

/** Порядок в переключателе: EN | ES | RU. */
export const switcherOrder: readonly Locale[] = ['en', 'es', 'ru'];

export function getTranslation(locale: Locale): Translation {
  return translations[locale];
}

/** Код языка в конфиге — один из языков, для которых есть словарь. */
export function toLocale(code: string): Locale {
  return (siteConfig.locales as readonly string[]).includes(code) ? (code as Locale) : (siteConfig.defaultLocale as Locale);
}
