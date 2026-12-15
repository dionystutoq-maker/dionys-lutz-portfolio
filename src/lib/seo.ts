/**
 * Данные для поисковиков и мессенджеров.
 *
 * OG_IMAGE — превью ссылки (public/og/<язык>.jpg), которое показывают Telegram, WhatsApp и соцсети.
 * structuredData — Schema.org JSON-LD: кто делает сайты и боты, что именно и по каким ценам, как связаться.
 * Собирается только из конфига и словарей: никаких отзывов, рейтингов и обещаний, которых нет на странице.
 */
import { isHourly, siteConfig } from '../config/site.ts';
import type { Locale } from '../config/site.ts';
import { getTranslation } from '../i18n/index.ts';
import { contactUrl, fillPrices } from './links.ts';
import { absoluteUrl } from './urls.ts';

/** Размер превью ссылки; таким его генерирует scripts/generate-images.mjs. */
export const OG_IMAGE = { width: 1200, height: 630 } as const;

/** Путь превью ссылки для языка: '/og/ru.jpg'. */
export function ogImagePath(locale: Locale): string {
  return `/og/${locale}.jpg`;
}

/** «tel:+79636000027» → «+79636000027»; другие форматы не пропускает. */
function phoneOf(tel: string | undefined): string | undefined {
  const number = tel?.replace(/^tel:/, '');
  return number && /^\+\d+$/.test(number) ? number : undefined;
}

/** Структурированные данные страницы языка: Person (Дионис) и ProfessionalService (его услуги). */
export function structuredData(locale: Locale): Record<string, unknown> {
  const t = getTranslation(locale);
  // Идентификаторы привязаны к корню сайта: на всех языках это одни и те же сущности
  const siteUrl = `${siteConfig.url}/`;
  const personId = `${siteUrl}#person`;
  const serviceId = `${siteUrl}#service`;
  const image = absoluteUrl(ogImagePath(locale));
  const imageObject = { '@type': 'ImageObject', url: image, width: OG_IMAGE.width, height: OG_IMAGE.height };

  const telegram = contactUrl();
  const telephone = phoneOf(siteConfig.socials.find((social) => social.id === 'phone')?.url);
  const sameAs = [
    telegram,
    ...siteConfig.socials.filter((social) => /^https?:/i.test(social.url)).map((social) => social.url),
  ];

  const offers = siteConfig.services.map((service) => {
    const item = t.services.items[service.id];
    return {
      '@type': 'Offer',
      itemOffered: { '@type': 'Service', name: item.name, description: item.includes.join('; ') },
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: service.priceFrom,
        priceCurrency: 'USD',
        minPrice: true, // цена «от»
        // У почасовых услуг единица — час: «/ час» в словаре → unitText «час» и код HUR по UN/CEFACT
        ...(isHourly(service) ? { unitCode: 'HUR', unitText: t.services.perHour.replace(/^\s*\/\s*/, '') } : {}),
      },
    };
  });

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Person',
        '@id': personId,
        name: siteConfig.name,
        jobTitle: t.meta.jobTitle,
        description: t.hero.subtitle,
        url: siteUrl,
        image: imageObject,
        ...(telephone ? { telephone } : {}),
        sameAs,
        knowsAbout: [...t.hero.pillars],
      },
      {
        '@type': 'ProfessionalService',
        '@id': serviceId,
        name: siteConfig.name,
        url: siteUrl,
        image: imageObject,
        description: fillPrices(t.meta.description, locale),
        inLanguage: locale,
        founder: { '@id': personId },
        employee: { '@id': personId },
        ...(telephone ? { telephone } : {}),
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'customer service',
          url: telegram,
          availableLanguage: [...siteConfig.locales],
          ...(telephone ? { telephone } : {}),
        },
        sameAs,
        hasOfferCatalog: {
          '@type': 'OfferCatalog',
          name: t.services.title,
          itemListElement: offers,
        },
      },
    ],
  };
}
