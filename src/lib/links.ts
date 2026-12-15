/**
 * Ссылки на контакт и кнопки заказа.
 * Единственная точка, где решается, куда ведёт кнопка заказа.
 */
import { siteConfig } from '../config/site.ts';
import type { Locale, ServiceId, ServiceUnit } from '../config/site.ts';
import { normalizeUsername } from '../config/validate.ts';
import { getTranslation } from '../i18n/index.ts';

/** Цены указаны в USD. */
export function formatPrice(amount: number): string {
  return `$${amount}`;
}

/** Единица цены после суммы: «$17 / час»; у цены за проект — пусто. */
export function formatUnit(unit: ServiceUnit | undefined, locale: Locale): string {
  return unit === 'hour' ? ` ${getTranslation(locale).services.perHour}` : '';
}

/** «от $190» / «from $190» / «desde $190»; почасовая — «от $17 / час». */
export function formatFromPrice(amount: number, locale: Locale, unit: ServiceUnit = 'project'): string {
  return `${getTranslation(locale).services.from} ${formatPrice(amount)}${formatUnit(unit, locale)}`;
}

/** Цена услуги из конфига с единицей: «$17 / час». Бросает ошибку, если услуги с таким id нет. */
export function priceOf(serviceId: string, locale: Locale): string {
  const service = siteConfig.services.find((item) => item.id === serviceId);
  if (!service) {
    throw new Error(`[links] Цена «${serviceId}» нужна в тексте, но такой услуги нет в src/config/site.ts.`);
  }
  return `${formatPrice(service.priceFrom)}${formatUnit(service.unit, locale)}`;
}

/**
 * Подставляет цены в шаблон текста: «боты от {price:tg-bot}» → «боты от $90».
 * Так цены в описаниях страниц не приходится править руками при смене конфига.
 */
export function fillPrices(template: string, locale: Locale): string {
  return template.replace(/\{price:([\w-]+)\}/g, (_match, id: string) => priceOf(id, locale));
}

/** Основной контакт: https://t.me/dionyslutz */
export function contactUrl(): string {
  return `https://t.me/${normalizeUsername(siteConfig.contact.telegram)}`;
}

/** Подпись прямой ссылки: 't.me/dionyslutz'. */
export function formatContactHandle(): string {
  return `t.me/${normalizeUsername(siteConfig.contact.telegram)}`;
}

/** Кому ведут кнопки заказа: Дионис, пока в конфиге не указан подтверждённый бот заявок. */
export function orderRecipient(): string {
  return normalizeUsername(siteConfig.leadsBot.username) || normalizeUsername(siteConfig.contact.telegram);
}

/** Черновик сообщения по услуге на языке посетителя. */
export function serviceDraft(serviceId: ServiceId, locale: Locale): string {
  const service = siteConfig.services.find((item) => item.id === serviceId);
  if (!service) {
    throw new Error(`[links] Услуга «${serviceId}» есть в словаре, но отсутствует в src/config/site.ts.`);
  }
  const { draft } = getTranslation(locale).services.items[serviceId];
  return draft.replace('{price}', formatPrice(service.priceFrom));
}

/**
 * Ссылка кнопки «Обсудить в Telegram».
 *
 * - Пока leadsBot.username пуст: https://t.me/<Дионис>?text=<черновик, закодированный в URL>.
 * - Если указан бот заявок: https://t.me/<бот>?start=<id услуги>-<язык>.
 *   Ботам Telegram передаёт только параметр start, текст черновика они не принимают.
 */
export function orderUrl(serviceId: ServiceId, locale: Locale): string {
  const base = `https://t.me/${orderRecipient()}`;
  if (normalizeUsername(siteConfig.leadsBot.username)) {
    const payload = `${serviceId}-${locale}`;
    return `${base}?start=${encodeURIComponent(payload)}`;
  }
  return `${base}?text=${encodeURIComponent(serviceDraft(serviceId, locale))}`;
}
