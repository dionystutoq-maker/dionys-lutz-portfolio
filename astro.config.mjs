// @ts-check
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';
import { siteConfig } from './src/config/site.ts';
import { lastModified } from './src/lib/last-modified.mjs';

/**
 * Все данные (домен, языки, контакты, цены) живут в src/config/site.ts.
 * Домен берётся оттуда: на хостинге его переопределяет переменная окружения PUBLIC_SITE_URL.
 * Из того же домена собираются canonical, hreflang, Open Graph, robots.txt и sitemap.
 */
export default defineConfig({
  site: siteConfig.url,
  trailingSlash: 'always',
  i18n: {
    locales: [...siteConfig.locales],
    defaultLocale: siteConfig.defaultLocale,
    routing: {
      // Маршруты всех языков с префиксом: /ru/, /en/, /es/. Корень / — выбор языка.
      prefixDefaultLocale: true,
      redirectToDefaultLocale: false,
    },
  },
  integrations: [
    sitemap({
      // В sitemap — только языковые версии. Корень / — выбор языка (noindex, редирект скриптом),
      // 404 интеграция исключает сама.
      filter: (page) => siteConfig.locales.some((lang) => new URL(page).pathname === `/${lang}/`),
      // hreflang-альтернативы внутри sitemap: та же таблица языков, что в <link rel="alternate"> на страницах.
      i18n: {
        defaultLocale: siteConfig.defaultLocale,
        locales: Object.fromEntries(siteConfig.locales.map((lang) => [lang, lang])),
      },
      // Дата обновления — дата последнего коммита, изменившего исходники (src/lib/last-modified.mjs),
      // а не время сборки: иначе она менялась бы при каждом деплое без изменений на странице.
      // Уходит в <lastmod> каждого адреса и в сам sitemap-index.xml.
      lastmod: lastModified(),
      // <priority> читает Яндекс (Google его не учитывает): три языковые версии одинаково важны —
      // это одна и та же страница на разных языках.
      priority: 1,
      // x-default — языком по умолчанию, как и в <head> страниц.
      serialize: (item) => {
        const links = item.links ?? [];
        const fallback = links.find((link) => link.lang === siteConfig.defaultLocale);
        if (!fallback || links.some((link) => link.lang === 'x-default')) return item;
        return { ...item, links: [...links, { url: fallback.url, lang: 'x-default' }] };
      },
    }),
  ],
});
