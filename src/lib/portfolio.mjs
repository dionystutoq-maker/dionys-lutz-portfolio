/**
 * Скриншоты проектов: файлы из public/portfolio/.
 *
 * Картинки отдаются ровно в том виде, в котором их положил владелец: без пересжатия,
 * обрезки и изменения пропорций. Поэтому сайт не обрабатывает их при сборке, а только
 * читает размеры из заголовка PNG — карточка заранее занимает место под нужные пропорции.
 *
 * Файл .mjs, а не .ts: ему нужны модули Node, а типов @types/node в проекте нет.
 */
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Папка со скриншотами внутри public/. */
const DIR = 'portfolio';

/** Первые 8 байтов любого PNG-файла. */
const PNG_SIGNATURE = '89504e470d0a1a0a';

/** public/ проекта: команды npm выполняются из его корня; запасной путь — от этого файла. */
const publicDir = [join(process.cwd(), 'public'), fileURLToPath(new URL('../../public/', import.meta.url))].find((dir) =>
  existsSync(dir),
);

/**
 * Скриншот проекта: адрес на сайте и размеры оригинала.
 * Если файла нет, останавливает сборку с пояснением, что и куда положить.
 *
 * @param {{ id: string, screenshot: string }} project
 * @returns {{ src: string, width: number, height: number }}
 */
export function screenshotOf(project) {
  const file = project.screenshot;
  /** @param {string} message @returns {never} */
  const fail = (message) => {
    throw new Error(`[config] projects.${project.id}: ${message}`);
  };

  if (!publicDir) {
    fail('не найдена папка public/. Запустите сборку из корня проекта.');
  }
  if (!/^[A-Za-z0-9_-]+\.png$/.test(file)) {
    fail(`screenshot «${file}» — ожидается имя PNG-файла латиницей, например kultura-barbershop.png.`);
  }

  const path = join(publicDir, DIR, file);
  if (!existsSync(path)) {
    fail(`нет скриншота public/${DIR}/${file}. Положите файл в public/${DIR}/.`);
  }

  // Ширина и высота записаны в заголовке IHDR (байты 16–23): декодировать картинку не нужно.
  const header = Buffer.alloc(24);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, header, 0, 24, 0);
  } finally {
    closeSync(fd);
  }
  if (header.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) {
    fail(`public/${DIR}/${file} — не PNG-файл. Сохраните скриншот в формате PNG.`);
  }

  return { src: `/${DIR}/${file}`, width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}
