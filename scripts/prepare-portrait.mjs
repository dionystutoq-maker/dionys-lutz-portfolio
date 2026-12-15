#!/usr/bin/env node
/**
 * Веб-версия портрета для первого экрана: src/assets/portrait.jpg.
 *
 * Источник — оригинал владельца из корня проекта (по умолчанию IMG_2495.PNG). Скрипт только
 * готовит файл к публикации: ориентация по EXIF, лёгкая микрорезкость (unsharp mask) и JPEG
 * без видимых потерь. Цветокоррекция, виньетка и холодный оттенок делаются CSS в Hero.astro —
 * их можно менять без перегенерации картинок. Резать и кадрировать ничего не нужно: карточку
 * обрезает сам сайт (object-fit: cover) под пропорции экрана.
 *
 * Запуск: npm run assets:portrait — после замены оригинала в корне проекта.
 * Astro в сборке сама пересводит этот файл в WebP/AVIF нужных размеров.
 */
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const master = join(root, process.argv[2] ?? 'IMG_2495.PNG');
const out = join(root, 'src', 'assets', 'portrait.jpg');

if (!existsSync(master)) {
  console.error(`Нет файла ${master}. Положите оригинал портрета в корень проекта или укажите имя: npm run assets:portrait -- IMG_0000.PNG`);
  process.exit(1);
}

const image = sharp(master).rotate();
const { width, height, format } = await image.metadata();
console.log(`Оригинал: ${format} ${width}×${height}`);

await image
  // Мягкая микрорезкость: без ореолов на контрастных кромках (m1), чуть сильнее на плоских участках (x1..y3)
  .sharpen({ sigma: 1.1, m1: 0.6, m2: 2.4, x1: 2, y2: 9, y3: 18 })
  .jpeg({ quality: 92, chromaSubsampling: '4:4:4', mozjpeg: true })
  .toFile(out);

const bytes = statSync(out).size;
console.log(`✔ src/assets/portrait.jpg — ${width}×${height}, ${Math.round(bytes / 1024)} КБ`);
