/**
 * robots.txt собирается при сборке, поэтому адрес sitemap всегда совпадает с доменом
 * из src/config/site.ts (или переменной PUBLIC_SITE_URL). Результат — dist/robots.txt.
 *
 * Секции две. Общая — для Google, Bing и остальных роботов. Отдельная для Яндекса: робот Яндекса
 * читает только «свою» секцию, если она есть, поэтому в ней повторено Allow, а Clean-param —
 * директива Яндекса, остальные поисковики её не понимают.
 */
import type { APIRoute } from 'astro';
import { siteConfig } from '../config/site.ts';

/** Параметры, которые не меняют содержание страницы: метки рекламных кампаний и рассылок. */
const UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

export const GET: APIRoute = () => {
  const lines = [
    'User-agent: *',
    'Allow: /',
    '',
    '# Yandex: URLs that differ only by UTM tags are the same page (no duplicate pages)',
    'User-agent: Yandex',
    'Allow: /',
    `Clean-param: ${UTM_PARAMS.join('&')} /`,
  ];
  if (siteConfig.url) {
    lines.push('', `Sitemap: ${siteConfig.url}/sitemap-index.xml`);
  }
  return new Response(`${lines.join('\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
