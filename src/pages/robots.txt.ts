/**
 * robots.txt собирается при сборке, поэтому адрес sitemap всегда совпадает с доменом
 * из src/config/site.ts (или переменной PUBLIC_SITE_URL). Результат — dist/robots.txt.
 */
import type { APIRoute } from 'astro';
import { siteConfig } from '../config/site.ts';

export const GET: APIRoute = () => {
  const lines = ['User-agent: *', 'Allow: /'];
  if (siteConfig.url) {
    lines.push('', `Sitemap: ${siteConfig.url}/sitemap-index.xml`);
  }
  return new Response(`${lines.join('\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
