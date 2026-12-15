#!/usr/bin/env node
/**
 * E2E-проверка щенка в реальном браузере (Playwright + установленный Chrome или Edge).
 *
 * Поднимает собранный сайт из dist/ и на трёх разрешениях (390×844, 768×1024, 1440×900) и трёх языках
 * (/ru/, /en/, /es/) выполняет пять проверок:
 *   1. Консоль и сеть: 0 ошибок console.error и pageerror, картинки щенка и тени загружены (200, naturalWidth > 0).
 *   2. Вырезка фона: крупные скриншоты щенка над тёмным футером (смотрит человек), плюс автоматическая
 *      проверка альфы: кромка тёмной шерсти без белой каёмки, белая шерсть внутри контура непрозрачна.
 *   3. Геометрия: щенок и кнопка мячика вписаны в экран, нет горизонтальной прокрутки, высота соответствует
 *      брейкпоинту, лапы на 12/8 px от нижней кромки; клики сквозь прозрачные области проходят.
 *   4. Интерактив: EXCITED (в том числе двойным нажатием) и полный цикл FETCH_BALL — мячик не улетает
 *      за левый край, щенок возвращается ровно домой, кнопка снова работает.
 *   5. Переключатель «Оформление» и prefers-reduced-motion: анимация останавливается, щенок скрывается, без ошибок.
 *
 * Запуск: npm run build && node scripts/test-puppy.mjs [--shots каталог]
 * Нужны установленный Chrome или Edge и модуль playwright-core (npm install --no-save playwright-core).
 * Выходной код 0 — все проверки пройдены.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shotsDir = shotsAt >= 0 ? args[shotsAt + 1] : '';

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/microsoft-edge',
];

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844, puppy: [64, 74], bottom: 8 },
  { name: 'tablet', width: 768, height: 1024, puppy: [76, 88], bottom: 12 },
  { name: 'desktop', width: 1440, height: 900, puppy: [88, 104], bottom: 12 },
];
const LOCALES = ['ru', 'en', 'es'];
/** Видимая высота щенка по брейкпоинту — та же, что в decor.css. */
const EXPECTED_HEIGHT = { mobile: 68, tablet: 82, desktop: 96 };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.txt': 'text/plain',
};

/** Статический сервер для dist/: каталог без слэша → редирект, каталог со слэшем → index.html. */
function serve() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        let file = join(dist, pathname);
        let info = await stat(file).catch(() => null);
        if (info?.isDirectory() && !pathname.endsWith('/')) {
          res.writeHead(301, { Location: `${pathname}/` });
          res.end();
          return;
        }
        if (pathname.endsWith('/')) file = join(file, 'index.html');
        info = await stat(file).catch(() => null);
        if (!info?.isFile()) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
        res.end(await readFile(file));
      } catch {
        res.writeHead(500);
        res.end();
      }
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

const results = [];
let failures = 0;
function record(label, ok, detail = '') {
  results.push({ label, ok, detail });
  if (!ok) failures++;
  console.log(`  ${ok ? '✔' : '✘'} ${label}${detail ? ` — ${detail}` : ''}`);
}

/** Слушает ошибки страницы; возвращает функцию, отдающую накопленное. */
function watch(page) {
  const problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`console.${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`));
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`http ${response.status()}: ${response.url()}`);
  });
  return () => problems;
}

/** Прямоугольник и видимые размеры щенка (лапы, высота) — по долям холста из src/lib/puppy.ts. */
const PUPPY_GEOMETRY = () => {
  const stage = document.querySelector('[data-puppy-stage]');
  const puppy = document.querySelector('[data-puppy]');
  const box = puppy.getBoundingClientRect();
  const body = Number.parseFloat(getComputedStyle(stage).getPropertyValue('--puppy-body'));
  const bleed = Number.parseFloat(getComputedStyle(stage).getPropertyValue('--puppy-bleed'));
  return {
    left: box.left,
    right: box.right,
    top: box.top,
    bottom: box.bottom,
    width: box.width,
    height: box.height,
    visibleHeight: box.height * body,
    pawBottom: box.bottom - box.height * bleed,
  };
};

const TRANSFORMS = () => {
  const read = (selector) => document.querySelector(selector)?.style.transform ?? '';
  return {
    el: read('[data-puppy]'),
    turn: read('.puppy__turn'),
    hop: read('.puppy__hop'),
    ball: read('[data-ball-fly]'),
    state: document.querySelector('[data-puppy-stage]')?.dataset.state ?? '',
    ballHidden: document.querySelector('[data-ball-fly]').hidden,
    buttonDisabled: document.querySelector('[data-ball]').disabled,
    ballRect: (() => {
      const rect = document.querySelector('[data-ball-fly]').getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    })(),
  };
};

/** Обе функции внедряются в страницу: они нужны и внутри других evaluate. */
const HELPERS = `window.__puppyTransforms = ${TRANSFORMS.toString()}; window.__puppyGeometry = ${PUPPY_GEOMETRY.toString()};`;

/** Щенок дома: смещение по горизонтали ≈ 0 и разворот scaleX ≈ 1 (браузер сериализует transform как «translate3d(0px, 0px, 0px) scaleX(1)»). */
function atHome(transforms) {
  const move = /^translate3d\((-?[\d.]+)px, (-?[\d.]+)px, (-?[\d.]+)px\)/.exec(transforms.el);
  const face = /^scaleX\((-?[\d.]+)\)/.exec(transforms.turn);
  return Boolean(move && face) && Math.abs(Number(move[1])) < 0.05 && Math.abs(Number(move[2])) < 0.05 && Math.abs(Number(face[1]) - 1) < 0.002;
}

/** Альфа-проверка PNG щенка по его пикселям (через canvas):
 *  - каёмка: полупрозрачный светлый пиксель, примыкающий к непрозрачной тёмной шерсти, — это белая каёмка;
 *  - дыры: белая шерсть внутри контура (морда, полоска, грудка, лапы) должна быть непрозрачной;
 *  - рамка: непрозрачных пикселей ровно на кромке холста быть не должно (силуэт не обрезан и без белой рамки). */
async function alphaAudit(page) {
  return page.evaluate(async () => {
    const image = new Image();
    image.src = document.querySelector('.puppy__body').src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const W = canvas.width;
    const H = canvas.height;
    const alpha = (x, y) => data[(y * W + x) * 4 + 3];
    const lum = (x, y) => {
      const i = (y * W + x) * 4;
      return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    };
    let partial = 0;
    let fringe = 0;
    const fringeAt = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const a = alpha(x, y);
        if (a < 12 || a > 235) continue;
        partial++;
        // Низ лап — кремовая шерсть на границе с полом: светлая кромка там законна
        if (y > H * 0.86 || a < 60 || lum(x, y) <= 190) continue;
        // Внешняя граница: рядом есть прозрачный пиксель
        let outer = false;
        for (let dy = -1; dy <= 1 && !outer; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (alpha(x + dx, y + dy) < 12) {
              outer = true;
              break;
            }
          }
        }
        if (!outer) continue;
        // Почти белый полупрозрачный пиксель — каёмка, если рядом непрозрачная тёмная шерсть и нет белой
        let darkNeighbour = false;
        let lightNeighbour = false;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (alpha(x + dx, y + dy) < 240) continue;
            if (lum(x + dx, y + dy) < 90) darkNeighbour = true;
            if (lum(x + dx, y + dy) > 170) lightNeighbour = true;
          }
        }
        if (darkNeighbour && !lightNeighbour) {
          fringe++;
          if (fringeAt.length < 6) fringeAt.push(`${x},${y} α=${a}`);
        }
      }
    }
    let borderOpaque = 0;
    for (let x = 0; x < W; x++) {
      if (alpha(x, 0) >= 200 || alpha(x, H - 1) >= 200) borderOpaque++;
    }
    for (let y = 0; y < H; y++) {
      if (alpha(0, y) >= 200 || alpha(W - 1, y) >= 200) borderOpaque++;
    }
    const inside = [
      ['полоска', 0.5, 0.1],
      ['морда', 0.5, 0.36],
      ['грудка', 0.5, 0.7],
      ['левая лапа', 0.36, 0.9],
      ['правая лапа', 0.64, 0.9],
    ].map(([name, fx, fy]) => {
      const x = Math.round(fx * W);
      const y = Math.round(fy * H);
      return { name, alpha: alpha(x, y), lum: Math.round(lum(x, y)) };
    });
    return { width: W, height: H, partial, fringe, fringeAt, borderOpaque, inside };
  });
}

async function run() {
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('dist/ не найден. Сначала выполните: npm run build');
    process.exit(1);
  }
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
  if (shotsDir) await mkdir(shotsDir, { recursive: true });

  const { server, url } = await serve();
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const viewport of VIEWPORTS) {
      for (const locale of LOCALES) {
        const tag = `${viewport.name} ${viewport.width}×${viewport.height} /${locale}/`;
        console.log(`\n[${tag}]`);
        const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
        const page = await context.newPage();
        await page.addInitScript({ content: HELPERS });
        const problems = watch(page);
        await page.goto(`${url}/${locale}/`, { waitUntil: 'networkidle' });
        await page.waitForSelector('html.dog-on [data-puppy]', { timeout: 5000 });

        // --- 1. Консоль и сеть
        const images = await page.evaluate(async () => {
          const check = async (selector) => {
            const image = document.querySelector(selector);
            await image.decode();
            return { src: image.getAttribute('src'), width: image.naturalWidth, height: image.naturalHeight, complete: image.complete };
          };
          return { puppy: await check('.puppy__body'), shadow: await check('.puppy__shadow') };
        });
        const imageStatus = await page.evaluate(async (sources) => {
          const out = [];
          for (const src of sources) {
            const response = await fetch(src);
            out.push({ src, status: response.status, bytes: (await response.arrayBuffer()).byteLength });
          }
          return out;
        }, [images.puppy.src, images.shadow.src]);
        record('1. картинки щенка и тени загружены (200, naturalWidth > 0)', images.puppy.width > 0 && images.shadow.width > 0 && imageStatus.every((item) => item.status === 200), `${images.puppy.width}×${images.puppy.height}, ${imageStatus.map((item) => `${item.src} ${(item.bytes / 1024).toFixed(1)} КБ`).join('; ')}`);

        // --- 3. Геометрия (до взаимодействий)
        const geometry = await page.evaluate(PUPPY_GEOMETRY);
        const layout = await page.evaluate(() => {
          const button = document.querySelector('[data-ball]').getBoundingClientRect();
          const stage = document.querySelector('[data-puppy-stage]').getBoundingClientRect();
          const hit = document.querySelector('[data-puppy-hit]');
          const cluster = document.querySelector('.decor__cluster').getBoundingClientRect();
          const pointerNone = ['[data-puppy-stage]', '[data-puppy]', '.puppy__turn', '.puppy__hop', '.puppy__body'].every((selector) => getComputedStyle(document.querySelector(selector)).pointerEvents === 'none');
          return {
            button: { left: button.left, right: button.right, top: button.top, bottom: button.bottom, width: button.width, height: button.height },
            stage: { left: stage.left, right: stage.right, bottom: stage.bottom },
            hitPointer: getComputedStyle(hit).pointerEvents,
            hitClip: hit.style.clipPath.startsWith('polygon('),
            hitLabel: hit.getAttribute('aria-label'),
            buttonLabel: document.querySelector('[data-ball]').getAttribute('aria-label'),
            clusterRight: cluster.right,
            pointerNone,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
          };
        });
        const expectedHeight = EXPECTED_HEIGHT[viewport.name];
        const within = (rect) => rect.left >= 0 && rect.right <= layout.innerWidth && rect.top >= 0 && rect.bottom <= layout.innerHeight;
        record(
          '3. щенок и кнопка мячика вписаны в экран',
          geometry.left >= 0 && geometry.right <= layout.innerWidth && geometry.top >= 0 && within(layout.button) && layout.stage.left >= 16,
          `щенок x ${geometry.left.toFixed(0)}–${geometry.right.toFixed(0)}, кнопка x ${layout.button.left.toFixed(0)}–${layout.button.right.toFixed(0)}, отступ сцены слева ${layout.stage.left.toFixed(0)} px`,
        );
        record('3. нет горизонтальной прокрутки', layout.scrollWidth <= layout.innerWidth, `scrollWidth ${layout.scrollWidth} ≤ ${layout.innerWidth}`);
        record(
          '3. высота щенка соответствует брейкпоинту',
          geometry.visibleHeight >= viewport.puppy[0] && geometry.visibleHeight <= viewport.puppy[1],
          `${geometry.visibleHeight.toFixed(1)} px (норма ${viewport.puppy[0]}–${viewport.puppy[1]}; задано ${expectedHeight})`,
        );
        record('3. лапы на заданном отступе от нижней кромки', Math.abs(layout.innerHeight - geometry.pawBottom - viewport.bottom) <= 1.5, `${(layout.innerHeight - geometry.pawBottom).toFixed(1)} px (норма ${viewport.bottom})`);
        const gap = geometry.left - layout.button.right;
        record('3. кнопка мячика 28×28 слева от щенка в 8–12 px, у нижней кромки', Math.abs(layout.button.width - 28) < 0.6 && Math.abs(layout.button.height - 28) < 0.6 && gap >= 8 && gap <= 12 && Math.abs(layout.button.bottom - geometry.pawBottom) <= 1.5, `${layout.button.width.toFixed(0)}×${layout.button.height.toFixed(0)}, зазор ${gap.toFixed(1)} px, кнопка на ${(layout.innerHeight - layout.button.bottom).toFixed(1)} px от низа`);
        record('3. контейнер и слои пропускают клики, кликабельны только силуэт и кнопка', layout.pointerNone && layout.hitPointer === 'auto' && layout.hitClip, `pointer-events: none у сцены и слоёв; у кнопки силуэта auto + clip-path (${layout.hitClip ? 'полигон' : 'нет'})`);
        record('3. aria-label на языке страницы', layout.hitLabel.length > 3 && layout.buttonLabel.length > 3, `«${layout.buttonLabel}» / «${layout.hitLabel}»`);

        // Клик сквозь прозрачную область: над ушами щенка, внутри рамки картинки
        const passThrough = await page.evaluate((puppy) => {
          const probe = document.createElement('button');
          probe.id = 'probe-under-puppy';
          probe.textContent = 'probe';
          probe.style.cssText = `position:fixed;left:${puppy.left}px;top:${puppy.top}px;width:${puppy.width}px;height:${puppy.height}px;z-index:1;padding:0;border:0;background:transparent;color:transparent;pointer-events:auto`;
          document.body.append(probe);
          window.__probeClicks = 0;
          probe.addEventListener('click', () => window.__probeClicks++);
          // Точка над левым ухом: прозрачный угол холста (там небо), но внутри рамки
          return { x: puppy.left + puppy.width * 0.04, y: puppy.top + puppy.height * 0.03 };
        }, geometry);
        await page.mouse.click(passThrough.x, passThrough.y);
        const probeClicks = await page.evaluate(() => window.__probeClicks);
        const stateAfterProbe = await page.evaluate(() => document.querySelector('[data-puppy-stage]').dataset.state);
        record('3. клик по прозрачной области рамки щенка проходит насквозь', probeClicks === 1 && stateAfterProbe !== 'excited', `зонд под щенком получил ${probeClicks} клик(а), состояние щенка «${stateAfterProbe}»`);
        await page.evaluate(() => document.querySelector('#probe-under-puppy')?.remove());

        // --- 2. Вырезка фона: скриншоты щенка над тёмным цветом сайта (в масштабе и ×3) + аудит альфы.
        // Тёмную панель контактов нельзя подогнать к нижней кромке окна (под ней футер), поэтому тёмная
        // поверхность — подложка цвета --bg-dark под декором: та же краска, что у тёмных панелей сайта.
        const underPuppy = () => {
          // Цвет поверхности под лапами щенка (слои декора не считаются)
          const box = document.querySelector('[data-puppy]').getBoundingClientRect();
          const layers = document.elementsFromPoint(box.left + box.width / 2, box.bottom - 4).filter((element) => !element.closest('.decor'));
          for (const element of layers) {
            let node = element;
            while (node && node !== document.documentElement) {
              const background = getComputedStyle(node).backgroundColor;
              if (background && background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
              node = node.parentElement;
            }
          }
          return '';
        };
        const lumOf = (css) => {
          const match = /rgba?\((\d+), (\d+), (\d+)/.exec(css);
          return match ? 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]) : 255;
        };
        const toDark = async (pg) => {
          await pg.evaluate(() => {
            const plate = document.createElement('div');
            plate.id = 'dark-under';
            plate.style.cssText = 'position:fixed;inset:auto 0 0 0;height:60vh;z-index:50;background:var(--bg-dark)';
            document.body.append(plate);
          });
          await pg.waitForTimeout(150);
          return pg.evaluate(underPuppy);
        };
        const darkColor = await toDark(page);
        const clipAround = (g, pad) => ({ x: Math.max(0, g.left - pad), y: Math.max(0, g.top - pad * 0.7), width: Math.min(viewport.width - Math.max(0, g.left - pad), g.width + pad * 2 + 160), height: Math.min(viewport.height - Math.max(0, g.top - pad * 0.7), g.height + pad * 1.4) });
        if (shotsDir) {
          const g = await page.evaluate(PUPPY_GEOMETRY);
          await page.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-dark.png`), clip: clipAround(g, 60) });
          const zoom = await context.newPage();
          await zoom.setViewportSize({ width: viewport.width, height: viewport.height });
          await zoom.goto(page.url(), { waitUntil: 'networkidle' });
          await zoom.waitForSelector('html.dog-on [data-puppy]');
          await toDark(zoom);
          // Крупно: CSS zoom 3× на сцене — то же изображение, втрое больше
          await zoom.evaluate(() => {
            document.querySelector('.decor__stage').style.zoom = '3';
          });
          await zoom.waitForTimeout(250);
          const z = await zoom.evaluate(PUPPY_GEOMETRY);
          await zoom.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-dark-x3.png`), clip: clipAround(z, 30) });
          await zoom.close();
        }
        const audit = await alphaAudit(page);
        record('2. фон под щенком для скриншотов — тёмный цвет сайта', lumOf(darkColor) < 90, darkColor);
        record('2. альфа: нет светлой каёмки у тёмной шерсти', audit.partial > 200 && audit.fringe <= 3, `полупрозрачных пикселей кромки ${audit.partial}, белых рядом с тёмной шерстью ${audit.fringe}${audit.fringeAt.length ? ` (${audit.fringeAt.join('; ')})` : ''}`);
        record('2. альфа: белая шерсть внутри контура непрозрачна (без дыр)', audit.inside.every((item) => item.alpha >= 250), audit.inside.map((item) => `${item.name} α=${item.alpha}`).join(', '));
        record('2. альфа: силуэт не обрезан и без белой рамки по краям холста', audit.borderOpaque === 0, `непрозрачных пикселей на кромке холста: ${audit.borderOpaque}`);
        await page.evaluate(() => {
          document.querySelector('#dark-under')?.remove();
          window.scrollTo(0, 0);
        });

        // --- 4. EXCITED: одиночный и двойной клик по щенку
        const center = { x: geometry.left + geometry.width / 2, y: geometry.top + geometry.height * 0.7 };
        await page.mouse.click(center.x, center.y);
        await page.waitForTimeout(120);
        const excited = await page.evaluate(TRANSFORMS);
        record('4. EXCITED: нажатие на щенка вызывает реакцию', excited.state === 'excited' && !/NaN/.test(excited.hop), `state=${excited.state}, hop=${excited.hop}`);
        if (shotsDir) {
          await page.waitForTimeout(260);
          await page.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-excited.png`), clip: { x: Math.max(0, geometry.left - 70), y: Math.max(0, geometry.top - 50), width: Math.min(viewport.width, geometry.width + 200), height: Math.min(viewport.height, geometry.height + 70) } });
        }
        await page.mouse.click(center.x, center.y);
        await page.waitForTimeout(60);
        await page.mouse.click(center.x, center.y);
        await page.waitForTimeout(60);
        await page.mouse.click(center.x, center.y);
        const stress = await page.evaluate(async () => {
          const samples = [];
          const start = performance.now();
          await new Promise((resolve) => {
            const sample = () => {
              const t = window.__puppyTransforms();
              samples.push(t.hop + '|' + t.el);
              if (performance.now() - start < 900) requestAnimationFrame(sample);
              else resolve();
            };
            requestAnimationFrame(sample);
          });
          const final = window.__puppyTransforms();
          return { bad: samples.filter((value) => /NaN|undefined/.test(value)).length, total: samples.length, final, sparks: document.querySelectorAll('.spark').length };
        });
        record('4. EXCITED: три быстрых нажатия подряд — без NaN и сбоя координат', stress.bad === 0 && stress.total > 20 && atHome(stress.final), `${stress.total} кадров, ошибочных ${stress.bad}; x=${stress.final.el}; искорок в DOM ${stress.sparks}`);
        await page.waitForFunction(() => document.querySelector('[data-puppy-stage]').dataset.state === 'idle', null, { timeout: 6000 });
        const settled = await page.evaluate(TRANSFORMS);
        record('4. EXCITED: после реакции щенок ровно дома', atHome(settled), `el=${settled.el}; turn=${settled.turn}`);

        // --- 4. FETCH_BALL: полный цикл. Каждый кадр — где мячик и щенок, пока кнопка заблокирована.
        // Параллельно снимается кадр бега за мячиком (для отчёта).
        const shotMidRun = shotsDir
          ? (async () => {
              await page.waitForTimeout(1300);
              await page.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-fetch.png`) });
            })()
          : Promise.resolve();
        const [game] = await Promise.all([
          page.evaluate(async () => {
          const button = document.querySelector('[data-ball]');
          const samples = { ballMinLeft: Infinity, ballMaxRight: -Infinity, ballMinTop: Infinity, puppyMinLeft: Infinity, bad: 0, frames: 0, states: new Set(), buttonDisabledFrames: 0, maxFrames: 0 };
          const sample = () => {
            const t = window.__puppyTransforms();
            samples.frames++;
            samples.states.add(t.state);
            if (/NaN|undefined/.test(t.el + t.turn + t.hop + t.ball)) samples.bad++;
            if (!t.ballHidden) {
              samples.ballMinLeft = Math.min(samples.ballMinLeft, t.ballRect.left);
              samples.ballMaxRight = Math.max(samples.ballMaxRight, t.ballRect.right);
              samples.ballMinTop = Math.min(samples.ballMinTop, t.ballRect.top);
            }
            const puppyLeft = document.querySelector('[data-puppy]').getBoundingClientRect().left;
            samples.puppyMinLeft = Math.min(samples.puppyMinLeft, puppyLeft);
          };
          const loop = () => {
            sample();
            if (!button.disabled) return;
            requestAnimationFrame(loop);
          };
          button.click();
          const started = window.__puppyTransforms();
          loop();
          await new Promise((resolve) => {
            const wait = () => (button.disabled ? requestAnimationFrame(wait) : resolve());
            requestAnimationFrame(wait);
          });
          sample();
          return { started, samples: { ...samples, states: [...samples.states] }, end: window.__puppyTransforms(), width: window.innerWidth };
          }),
          shotMidRun,
        ]);
        const s = game.samples;
        record('4. FETCH: кнопка блокируется на время игры, мяч и щенок остаются в экране', game.started.buttonDisabled && s.ballMinLeft >= 0 && s.ballMaxRight <= game.width && s.ballMinTop >= 0 && s.puppyMinLeft >= 0, `мяч x ${s.ballMinLeft.toFixed(0)}–${s.ballMaxRight.toFixed(0)} (окно ${game.width}), верх ${s.ballMinTop.toFixed(0)}; щенок левее всех на x=${s.puppyMinLeft.toFixed(0)}`);
        record('4. FETCH: пройдены шаги броска, бега, подбора, разворота, возврата и победы', ['fetch:wait', 'fetch:chase', 'fetch:pickup', 'fetch:turn', 'fetch:return', 'fetch:drop', 'fetch:celebrate', 'idle'].every((state) => s.states.includes(state)), s.states.join(' → '));
        record('4. FETCH: без NaN за весь цикл', s.bad === 0 && s.frames > 60, `${s.frames} кадров, ошибочных ${s.bad}`);
        record('4. FETCH: щенок вернулся ровно в исходную точку, кнопка снова работает', atHome(game.end) && !game.end.buttonDisabled && game.end.ballHidden && game.end.state === 'idle', `el=${game.end.el}; turn=${game.end.turn}; кнопка ${game.end.buttonDisabled ? 'заблокирована' : 'активна'}; state=${game.end.state}`);

        // --- 5. Переключатель «Оформление»
        await page.click('[data-panel-open]');
        await page.waitForSelector('[data-panel]:not([hidden])');
        const dogSwitch = 'label.decor__switch:has(input[data-setting="dog"])';
        await page.click(dogSwitch);
        await page.waitForTimeout(200);
        const off = await page.evaluate(async () => {
          const on = document.documentElement.classList.contains('dog-on');
          const stage = getComputedStyle(document.querySelector('[data-puppy-stage]')).display;
          const first = document.querySelector('.puppy__hop').style.transform;
          await new Promise((resolve) => setTimeout(resolve, 350));
          const second = document.querySelector('.puppy__hop').style.transform;
          const ball = getComputedStyle(document.querySelector('[data-ball-fly]')).display;
          return { on, stage, still: first === second, ball, state: document.querySelector('[data-puppy-stage]').dataset.state, pressed: document.querySelector('[data-dog-toggle]').getAttribute('aria-pressed') };
        });
        record('5. переключатель «Оформление»: щенок скрыт, анимация остановлена', !off.on && off.stage === 'none' && off.still && off.pressed === 'false', `dog-on=${off.on}, сцена display=${off.stage}, кадры ${off.still ? 'не меняются' : 'ИДУТ'}, aria-pressed=${off.pressed}`);
        await page.click(dogSwitch);
        await page.waitForTimeout(250);
        const on = await page.evaluate(async () => {
          const first = document.querySelector('.puppy__hop').style.transform;
          await new Promise((resolve) => setTimeout(resolve, 350));
          const second = document.querySelector('.puppy__hop').style.transform;
          return { on: document.documentElement.classList.contains('dog-on'), moving: first !== second, stage: getComputedStyle(document.querySelector('[data-puppy-stage]')).display, state: document.querySelector('[data-puppy-stage]').dataset.state };
        });
        record('5. повторное включение: щенок вернулся и дышит', on.on && on.moving && on.stage === 'flex' && on.state === 'idle', `dog-on=${on.on}, сцена display=${on.stage}, кадры ${on.moving ? 'идут' : 'СТОЯТ'}, state=${on.state}`);

        // --- 1 (итог по странице): консоль и сеть
        const pageProblems = problems();
        record('1. console.error, pageerror и сбои сети — 0', pageProblems.length === 0, pageProblems.length ? pageProblems.slice(0, 5).join(' | ') : 'чисто');
        await context.close();
      }
    }

    // --- 5. prefers-reduced-motion
    console.log('\n[reduced motion desktop 1440×900 /ru/]');
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${url}/ru/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    const reduced = await page.evaluate(() => ({
      on: document.documentElement.classList.contains('dog-on'),
      stage: getComputedStyle(document.querySelector('[data-puppy-stage]')).display,
      ball: getComputedStyle(document.querySelector('[data-ball-fly]')).display,
      note: document.querySelector('[data-note]').textContent,
    }));
    record('5. reduced-motion: щенок и мячик не показываются', !reduced.on && reduced.stage === 'none' && reduced.ball === 'none', `dog-on=${reduced.on}, сцена display=${reduced.stage}, мяч display=${reduced.ball}; заметка: «${reduced.note}»`);
    const reducedProblems = problems();
    record('1. reduced-motion: ошибок в консоли нет', reducedProblems.length === 0, reducedProblems.length ? reducedProblems.slice(0, 5).join(' | ') : 'чисто');
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\nИтог: ${results.length - failures} из ${results.length} проверок пройдено.`);
  if (failures) process.exit(1);
}

await run();
