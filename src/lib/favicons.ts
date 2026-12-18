/**
 * Иконки и цвета сайта за пределами страницы: вкладка браузера, домашний экран телефона,
 * значок приложения, строка адреса. Иконки в public/ генерирует scripts/generate-images.mjs
 * (`npm run assets:images`) — это та же монограмма DL, что в шапке (src/components/Monogram.astro).
 *
 * Пути здесь — единственный источник для <link> в <head>, манифеста и проверки сборки.
 */
export const FAVICONS = {
  /** 16, 32 и 48 px в одном файле — для вкладки браузера и выдачи Google. */
  ico: '/favicon.ico',
  svg: '/favicon.svg',
  /** PNG 48 px: кратный 48 размер, который Google просит для выдачи на телефонах. */
  png48: '/favicon-48.png',
  /** iOS сам скругляет углы — файл полный квадрат 180×180. */
  apple: '/apple-touch-icon.png',
  png192: '/icon-192.png',
  png512: '/icon-512.png',
  /** Полный квадрат без скруглённых углов: Android вырезает из иконки фигуру своего лаунчера. */
  maskable512: '/icon-maskable-512.png',
} as const;

/** Иконки веб-приложения из public/ — для манифеста (src/pages/manifest.webmanifest.ts). */
export const MANIFEST_ICONS = [
  { src: FAVICONS.png192, sizes: '192x192', type: 'image/png' },
  { src: FAVICONS.png512, sizes: '512x512', type: 'image/png' },
  { src: FAVICONS.maskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] as const;

/** Все файлы иконок: если какого-то нет в сборке, npm run verify сообщит. */
export const FAVICON_FILES: readonly string[] = [
  FAVICONS.ico,
  FAVICONS.svg,
  FAVICONS.png48,
  FAVICONS.apple,
  FAVICONS.png192,
  FAVICONS.png512,
  FAVICONS.maskable512,
];

/** Фон страницы и цвет темы браузера — то же значение, что `--bg` в src/styles/global.css (:root). */
export const THEME_COLOR = '#e2ddd2';
