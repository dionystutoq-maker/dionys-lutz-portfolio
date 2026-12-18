#!/usr/bin/env node
/**
 * Перегенерация растровых картинок, которые лежат в public/ как готовые файлы:
 *   - og/ru.jpg, og/en.jpg, og/es.jpg      — превью ссылки 1200×630 (Telegram, соцсети)
 *   - favicon.ico                          — 16, 32 и 48 px
 *   - favicon-48.png                       — 48 px (фавиконка Google в выдаче на телефонах)
 *   - apple-touch-icon.png                 — 180×180
 *   - icon-192.png, icon-512.png           — иконки манифеста (домашний экран Android, Chrome)
 *   - icon-maskable-512.png                — то же полным квадратом: лаунчер вырезает из него свою фигуру
 *
 * Список файлов дублируется в src/lib/favicons.ts.
 *
 * Запуск: npm run assets:images            — превью ссылок и иконки
 *         npm run assets:images -- --icons-only   — только иконки (после смены монограммы)
 * Нужны установленный Chrome или Edge и модуль playwright-core:
 *   npm install --no-save playwright-core
 *
 * Превью ссылок нужно перегенерировать после смены заголовка, цен или портрета.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { siteConfig, isFeatured } from '../src/config/site.ts';
import { getTranslation } from '../src/i18n/index.ts';
import { formatFromPrice } from '../src/lib/links.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
const fileUrl = (...parts) => pathToFileURL(join(root, ...parts)).href;

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/microsoft-edge',
];

/** Монограмма DL — тот же рисунок, что в src/components/Monogram.astro и public/favicon.svg. */
function monogram({ size, radius = 16 }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="${radius}" fill="#d2372b"/>
    <g fill="none" stroke="#faf6ee" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 19v26M14 19h6a13 13 0 0 1 0 26h-6"/>
      <path d="M41 19v26h10"/>
    </g>
  </svg>`;
}

/** Палитра страницы-превью — те же значения, что в src/styles/global.css (:root). */
const PALETTE = { bg: '#e2ddd2', ink: '#1a1e22', lineStrong: '#b3a589', tint: '#cddad3' };

const FONT_FACES = `
@font-face { font-family: 'Manrope'; font-weight: 200 800; font-display: block;
  src: url('${fileUrl('src', 'assets', 'fonts', 'manrope-latin-var.woff2')}') format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@font-face { font-family: 'Manrope'; font-weight: 200 800; font-display: block;
  src: url('${fileUrl('src', 'assets', 'fonts', 'manrope-cyrillic-var.woff2')}') format('woff2');
  unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116; }`;

const escapeHtml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function ogPage(locale) {
  const t = getTranslation(locale);
  const prices = siteConfig.services.filter((service) => !isFeatured(service)).slice(0, 3);
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><style>${FONT_FACES}
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
  body { position: relative; background: ${PALETTE.bg}; color: ${PALETTE.ink}; font-family: 'Manrope', 'Segoe UI', Arial, sans-serif; }
  .brand { position: absolute; left: 76px; top: 58px; display: flex; align-items: center; gap: 18px;
    font-size: 34px; font-weight: 800; letter-spacing: -0.01em; }
  h1 { position: absolute; left: 76px; top: 156px; width: 690px; margin: 0;
    font-size: 68px; font-weight: 800; line-height: 1.06; letter-spacing: -0.035em; text-wrap: balance; }
  .prices { position: absolute; left: 76px; bottom: 66px; display: flex; gap: 14px; }
  .price { padding: 10px 22px; border: 2px solid ${PALETTE.lineStrong}; border-radius: 999px;
    font-size: 24px; font-weight: 600; white-space: nowrap; }
  .price b { font-weight: 800; margin-left: 10px; }
  .back { position: absolute; right: 56px; top: 41px; width: 330px; height: 420px;
    border-radius: 28px; background: ${PALETTE.tint}; }
  /* Та же лёгкая цветокоррекция, что у портрета на сайте (Hero.astro) */
  .portrait { position: absolute; right: 72px; top: 57px; width: 330px; height: 420px;
    border-radius: 28px; object-fit: cover; object-position: top; filter: contrast(1.06) saturate(.88) brightness(1.03);
    box-shadow: 0 32px 64px -32px rgba(20,24,28,.5); }
</style></head>
<body>
  <div class="back"></div>
  <img class="portrait" src="${fileUrl('src', 'assets', 'portrait.jpg')}" alt="">
  <div class="brand">${monogram({ size: 56 })}<span>${escapeHtml(siteConfig.name)}</span></div>
  <h1>${escapeHtml(t.hero.title)}</h1>
  <div class="prices">${prices
    .map((service) => `<span class="price">${escapeHtml(t.services.items[service.id].short)}<b>${escapeHtml(formatFromPrice(service.priceFrom, locale))}</b></span>`)
    .join('')}</div>
</body></html>`;
}

function iconPage(size, radius) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${size}px; height: ${size}px; overflow: hidden; background: transparent; }
    body { display: flex; align-items: center; justify-content: center; }
  </style></head><body>${monogram({ size, radius })}</body></html>`;
}

/** ICO с PNG-вставками: заголовок, каталог из N записей и сами PNG подряд. */
function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = Buffer.alloc(16 * pngs.length);
  let offset = 6 + entries.length;
  const order = [...pngs].sort((a, b) => a.size - b.size);
  order.forEach(({ size, data }, index) => {
    const entry = entries.subarray(index * 16, index * 16 + 16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
  });
  return Buffer.concat([header, entries, ...order.map(({ data }) => data)]);
}

async function main() {
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    console.error('Нет модуля playwright-core. Установите его без записи в package.json:');
    console.error('  npm install --no-save playwright-core');
    process.exit(1);
  }

  const executablePath = BROWSERS.find((candidate) => existsSync(candidate));
  if (!executablePath) {
    console.error('Не найден Chrome или Edge. Укажите путь к браузеру в списке BROWSERS скрипта.');
    process.exit(1);
  }

  const work = await mkdtemp(join(tmpdir(), 'dionys-lutz-images-'));
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });

    // --- Превью ссылок
    if (!process.argv.includes('--icons-only')) {
      await mkdir(join(publicDir, 'og'), { recursive: true });
      for (const locale of siteConfig.locales) {
        const html = join(work, `og-${locale}.html`);
        await writeFile(html, ogPage(locale), 'utf8');
        await page.setViewportSize({ width: 1200, height: 630 });
        await page.goto(pathToFileURL(html).href);
        await page.evaluate(() => document.fonts.ready);
        const out = join(publicDir, 'og', `${locale}.jpg`);
        await page.screenshot({ path: out, type: 'jpeg', quality: 88 });
        console.log(`✔ public/og/${locale}.jpg`);
      }
    }

    // --- Иконки
    const png = async (size, radius) => {
      const html = join(work, `icon-${size}-${radius}.html`);
      await writeFile(html, iconPage(size, radius), 'utf8');
      await page.setViewportSize({ width: size, height: size });
      await page.goto(pathToFileURL(html).href);
      return page.screenshot({ type: 'png', omitBackground: true });
    };

    // 48 px используется дважды: внутри favicon.ico и отдельным PNG для мобильной выдачи Google
    const favicons = [];
    for (const size of [16, 32, 48]) favicons.push({ size, data: await png(size, 16) });
    await writeFile(join(publicDir, 'favicon.ico'), buildIco(favicons));
    console.log('✔ public/favicon.ico');
    await writeFile(join(publicDir, 'favicon-48.png'), favicons[2].data);
    console.log('✔ public/favicon-48.png');

    // iOS сам скругляет углы, поэтому иконка — полный квадрат без прозрачности
    await writeFile(join(publicDir, 'apple-touch-icon.png'), await png(180, 0));
    console.log('✔ public/apple-touch-icon.png');

    // Иконки манифеста: домашний экран Android, значок сайта в Chrome
    await writeFile(join(publicDir, 'icon-192.png'), await png(192, 16));
    console.log('✔ public/icon-192.png');
    await writeFile(join(publicDir, 'icon-512.png'), await png(512, 16));
    console.log('✔ public/icon-512.png');
    // maskable — полный квадрат: лаунчер вырезает из иконки круг или «каплю», скруглённые углы оставили бы просветы
    await writeFile(join(publicDir, 'icon-maskable-512.png'), await png(512, 0));
    console.log('✔ public/icon-maskable-512.png');
  } finally {
    await browser.close();
    await rm(work, { recursive: true, force: true });
  }
}

await main();
