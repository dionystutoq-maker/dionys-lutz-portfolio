/**
 * Дата последнего изменения сайта — для <lastmod> в sitemap.
 *
 * Поисковики сверяют lastmod с тем, изменилась ли страница на самом деле: дата, которая сдвигается
 * при каждой сборке, доверия не вызывает. Поэтому берётся дата последнего коммита, затронувшего
 * исходники сайта. Без git (сборка из архива) — время изменения самого нового файла исходников,
 * а если и его нет — время сборки. Дата из будущего (расхождение часов) заменяется текущей.
 *
 * Файл .mjs, а не .ts, — по той же причине, что и portfolio.mjs: нужны модули Node.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Что делает страницу: изменилось что-то из этого — изменилась и страница. */
const SOURCES = ['src', 'public', 'astro.config.mjs', 'package.json'];

/** Дата последнего коммита, изменившего SOURCES; null, если git недоступен или истории нет. */
function commitDate() {
  try {
    // safe.directory — на хостинге репозиторий принадлежит другому пользователю, и без этого git откажется работать
    const out = execFileSync('git', ['-c', 'safe.directory=*', 'log', '-1', '--format=%cI', '--', ...SOURCES], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
    const date = new Date(out.trim());
    return Number.isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}

/** Самое позднее время изменения файла среди исходников; null, если файлов нет. */
function newestMtime() {
  let latest = null;
  const visit = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) {
        const mtime = statSync(path).mtimeMs;
        if (latest === null || mtime > latest) latest = mtime;
      }
    }
  };
  for (const source of SOURCES) {
    const path = join(root, source);
    if (!existsSync(path)) continue;
    if (statSync(path).isDirectory()) visit(path);
    else {
      const mtime = statSync(path).mtimeMs;
      if (latest === null || mtime > latest) latest = mtime;
    }
  }
  return latest === null ? null : new Date(latest);
}

/** Дата последнего изменения сайта; никогда не позже текущего момента. */
export function lastModified() {
  const now = new Date();
  const date = commitDate() ?? newestMtime() ?? now;
  return date > now ? now : date;
}
