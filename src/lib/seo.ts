/**
 * Данные для поисковиков и мессенджеров.
 *
 * OG_IMAGE — превью ссылки (public/og/<язык>.jpg), которое показывают Telegram, WhatsApp и соцсети.
 * structuredData — Schema.org JSON-LD: кто делает сайты и боты (Person), что именно и по каким ценам
 * (ProfessionalService с OfferCatalog), какой это сайт и какая это страница (WebSite, WebPage).
 * Собирается только из конфига и словарей: никаких отзывов, рейтингов и обещаний, которых нет на странице.
 */
import { isHourly, siteConfig } from '../config/site.ts';
import type { Locale } from '../config/site.ts';
import { getTranslation } from '../i18n/index.ts';
import { contactUrl, fillPrices } from './links.ts';
import { FAVICONS } from './favicons.ts';
import { absoluteUrl, localePath } from './urls.ts';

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

/**
 * Структурированные данные страницы языка.
 *
 * Идентификаторы человека, сайта, услуг и предложений привязаны к корню: на всех языках это одни
 * и те же сущности, и поисковик объединяет их в одну. Идентификатор страницы (WebPage), наоборот,
 * у каждого языка свой — страницы различаются текстом.
 */
export function structuredData(locale: Locale): Record<string, unknown> {
  const t = getTranslation(locale);
  const siteUrl = `${siteConfig.url}/`;
  const pageUrl = absoluteUrl(localePath(locale));
  const websiteId = `${siteUrl}#website`;
  const webpageId = `${pageUrl}#webpage`;
  const personId = `${siteUrl}#person`;
  const serviceId = `${siteUrl}#service`;

  const image = absoluteUrl(ogImagePath(locale));
  const imageObject = { '@type': 'ImageObject', url: image, width: OG_IMAGE.width, height: OG_IMAGE.height };
  /** Монограмма DL — логотип сайта (тот же файл, что в манифесте). */
  const logoObject = { '@type': 'ImageObject', url: absoluteUrl(FAVICONS.png512), width: 512, height: 512 };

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
      '@id': `${siteUrl}#offer-${service.id}`,
      itemOffered: {
        '@type': 'Service',
        '@id': `${siteUrl}#service-${service.id}`,
        name: item.name,
        description: item.includes.join('; '),
      },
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

  /** Описание страницы с ценами из конфига. */
  const description = fillPrices(t.meta.description, locale);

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
        worksFor: { '@id': serviceId },
        ...(telephone ? { telephone } : {}),
        sameAs,
        knowsAbout: [...t.hero.pillars],
      },
      {
        '@type': 'ProfessionalService',
        '@id': serviceId,
        name: siteConfig.name,
        url: siteUrl,
        logo: logoObject,
        image: imageObject,
        description,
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
          '@id': `${siteUrl}#offers`,
          name: t.services.title,
          itemListElement: offers,
        },
      },
      {
        '@type': 'WebSite',
        '@id': websiteId,
        name: siteConfig.name,
        url: siteUrl,
        inLanguage: [...siteConfig.locales],
        publisher: { '@id': personId },
      },
      {
        '@type': 'WebPage',
        '@id': webpageId,
        url: pageUrl,
        name: t.meta.title,
        description,
        inLanguage: locale,
        isPartOf: { '@id': websiteId },
        about: { '@id': serviceId },
        primaryImageOfPage: imageObject,
      },
    ],
  };
}
