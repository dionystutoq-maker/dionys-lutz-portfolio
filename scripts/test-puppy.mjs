#!/usr/bin/env node
/**
 * E2E-проверка 3D-щенка (Three.js / WebGL) в реальном браузере (Playwright + установленный Chrome или Edge).
 *
 * Поднимает собранный сайт из dist/ — в HTML добавляется data-puppy-debug, поэтому в странице
 * доступна диагностика window.__dlPuppy (поза, счётчик кадров, офлайн-рендер голоса, пошаговая
 * прокрутка анимации). На трёх разрешениях (390×844 с плотностью 3, 768×1024, 1440×900) и трёх
 * языках (/ru/, /en/, /es/) выполняет шесть групп проверок:
 *   1. Консоль, сеть и WebGL: 0 ошибок и предупреждений, контекст WebGL2, devicePixelRatio ≤ 2,
 *      холст размером с контейнер, сцена рисует.
 *   2. Картинка: щенок есть на холсте (непрозрачные пиксели), не обрезан кромками, объёмный
 *      (широкий диапазон яркости — свет и тень), читается на тёмной панели сайта, анимация живая.
 *   3. Геометрия и указатель: контейнер 140×150 (105×115 на телефоне) в правом нижнем углу,
 *      без горизонтальной прокрутки; кликом отвечают только силуэт щенка и кнопки — прозрачные
 *      углы пропускают клики насквозь; подписи на языке страницы; в конце страницы под щенком
 *      нет текста подвала.
 *   4. Поведение: IDLE → наведение → ATTENTIVE (уши, наклон головы, язык, хвост — без звука) →
 *      нажатие → EXCITED (прыжок, два движения челюсти, ровно один лай) → IDLE; звук
 *      выключается; игра с мячиком (бросок, отскоки, ловля лапой, возврат — без звука); на
 *      телефоне первое касание только привлекает внимание.
 *   5. Переключатели: «Оформление» прячет щенка и останавливает кадры; при
 *      prefers-reduced-motion щенка и загрузки Three.js нет вовсе; без WebGL виджет сворачивается;
 *      без data-puppy-debug диагностика на window не появляется.
 *   6. Голос: офлайн-рендер «тяф-гав» — без клиппинга, два слога, тёплый спектр без «пищащих» верхов.
 *
 * Анимацию тест прокручивает сам (step: 60 шагов на секунду, без отрисовки), поэтому он не
 * зависит от того, сколько кадров в секунду выдаёт программный WebGL в headless-браузере.
 *
 * Запуск: npm run build && node scripts/test-puppy.mjs [--shots каталог] [--only mobile,desktop] [--quiet]
 * Нужны установленный Chrome или Edge и модуль playwright-core (npm install --no-save playwright-core).
 * Выходной код 0 — все проверки пройдены.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? (args[at + 1] ?? '') : '';
};
const shotsDir = option('--shots');
const only = option('--only').split(',').filter(Boolean);
/** --quiet: печатать только неудачные проверки и итог. */
const quiet = args.includes('--quiet');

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
  { name: 'mobile', width: 390, height: 844, scale: 3, touch: true, size: [105, 115] },
  { name: 'tablet', width: 768, height: 1024, scale: 2, touch: false, size: [140, 150] },
  { name: 'desktop', width: 1440, height: 900, scale: 1, touch: false, size: [140, 150] },
].filter((viewport) => !only.length || only.includes(viewport.name));
const LOCALES = ['ru', 'en', 'es'];
/** Доля непрозрачных пикселей холста, в пределах которой щенок занимает кадр — не пусто и не «в упор». */
const OPAQUE_MIN = 0.1;
const OPAQUE_MAX = 0.55;
/** Один слог лая — два осциллятора (voice.ts). */
const OSCILLATORS_PER_BARK = 4;
const FRAME = 1 / 60;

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

/** Статический сервер для dist/: каталог без слэша → редирект, каталог со слэшем → index.html.
 * В HTML добавляется data-puppy-debug (кроме адресов с ?clean=1) — доступ к диагностике щенка. */
function serve() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const request = new URL(req.url, 'http://localhost');
        const pathname = decodeURIComponent(request.pathname);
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
        let body = await readFile(file);
        // Корень (/) перенаправляет на язык скриптом; тест всегда открывает языковые страницы
        if (extname(file) === '.html' && !request.searchParams.has('clean')) {
          body = body.toString().replace('<html ', '<html data-puppy-debug ');
        }
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
        res.end(body);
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
  if (!quiet || !ok) console.log(`  ${ok ? '✔' : '✘'} ${label}${detail ? ` — ${detail}` : ''}`);
}

/** Слушает ошибки страницы; возвращает функцию, отдающую накопленное. */
function watch(page, threeChunks) {
  const problems = [];
  page.on('console', (message) => {
    const text = message.text();
    // Программный WebGL (SwiftShader) в headless ругается на производительность, когда
    // Playwright снимает скриншот (ReadPixels): это не ошибка страницы
    if (/GL Driver Message.*ReadPixels/.test(text)) return;
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`console.${message.type()}: ${text}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`));
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`http ${response.status()}: ${response.url()}`);
  });
  const requested = [];
  page.on('request', (request) => {
    if (threeChunks.some((chunk) => request.url().endsWith(chunk))) requested.push(request.url());
  });
  return () => ({ problems, requested });
}

/** Считает создания AudioContext и осцилляторов: звук щенка возникает только по нажатию. */const AUDIO_PROBE = `(() => {
  window.__audio = { contexts: 0, oscillators: 0 };
  const Original = window.AudioContext;
  if (!Original) return;
  window.AudioContext = class extends Original {
    constructor(...args) {
      super(...args);
      window.__audio.contexts++;
      window.__audio.instance = this;
    }
    createOscillator() {
      window.__audio.oscillators++;
      return super.createOscillator();
    }
  };
})();`;

const audio = (page) =>
  page.evaluate(() => {
    // Счётчик создаётся в странице строкой AUDIO_PROBE — для TypeScript его нет на window
    const probe = /** @type {any} */ (window).__audio;
    return { contexts: probe.contexts, oscillators: probe.oscillators, state: probe.instance?.state ?? null };
  });

/**
 * Содержимое холста WebGL с настоящей альфой: рисует кадр и сразу забирает PNG, пока браузер
 * не очистил буфер после композиции. Снимок страницы для этого не годится — холст прозрачный,
 * и на снимке под ним виден фон страницы.
 */
async function canvasPng(page) {
  const data = await page.evaluate(() => {
    window.__dlPuppy.draw();
    return document.querySelector('[data-puppy3d-canvas]').toDataURL('image/png');
  });
  return Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
}

const luminance = (data, i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/** Непрозрачные пиксели (щенок) на изображении с альфой: доля, рамка и яркость. */
async function analyze(image) {
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let opaque = 0;
  let sum = 0;
  let sumSq = 0;
  let left = info.width;
  let right = -1;
  let top = info.height;
  let bottom = -1;
  const lum = [];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4;
      if (data[i + 3] < 200) continue;
      const l = luminance(data, i);
      opaque++;
      sum += l;
      sumSq += l * l;
      lum.push(l);
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  lum.sort((a, b) => a - b);
  const at = (q) => lum[Math.min(lum.length - 1, Math.floor(lum.length * q))] ?? 0;
  const mean = opaque ? sum / opaque : 0;
  return {
    width: info.width,
    height: info.height,
    opaque,
    share: opaque / (info.width * info.height),
    mean,
    sigma: opaque ? Math.sqrt(Math.max(0, sumSq / opaque - mean ** 2)) : 0,
    p5: at(0.05),
    p95: at(0.95),
    box: { left, right, top, bottom },
    data,
  };
}

/** Разница двух кадров в пикселях, где щенок есть хотя бы на одном. */
function diff(a, b) {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i + 3] < 200 && b.data[i + 3] < 200) continue;
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 24) changed++;
  }
  return changed;
}

/** На снимке страницы под маской силуэта: яркость щенка и окружения, доля светлых и тёмных пикселей щенка. */
async function screenContrast(page, clip, maskPng) {
  const shot = await sharp(await page.screenshot({ clip })).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const mask = await sharp(maskPng).ensureAlpha().resize(shot.info.width, shot.info.height, { kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
  let puppy = 0;
  let puppyCount = 0;
  let around = 0;
  let aroundCount = 0;
  const luminances = [];
  for (let i = 0; i < shot.data.length; i += 4) {
    if (mask.data[i + 3] >= 200) {
      const l = luminance(shot.data, i);
      puppy += l;
      puppyCount++;
      luminances.push(l);
    } else {
      around += luminance(shot.data, i);
      aroundCount++;
    }
  }
  const background = aroundCount ? around / aroundCount : 0;
  const bright = luminances.filter((l) => l > background + 40).length;
  const dark = luminances.filter((l) => l < background - 60).length;
  return {
    puppy: puppyCount ? puppy / puppyCount : 0,
    around: background,
    count: puppyCount,
    brightShare: puppyCount ? bright / puppyCount : 0,
    darkShare: puppyCount ? dark / puppyCount : 0,
  };
}

/** Быстрое преобразование Фурье (radix-2, по месту): действительная последовательность → спектр. */
function fft(real, imag) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = real[i + k];
        const ui = imag[i + k];
        const vr = real[i + k + len / 2] * cr - imag[i + k + len / 2] * ci;
        const vi = real[i + k + len / 2] * ci + imag[i + k + len / 2] * cr;
        real[i + k] = ur + vr;
        imag[i + k] = ui + vi;
        real[i + k + len / 2] = ur - vr;
        imag[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Анализ голоса: пик, длина, число слогов, центр спектра и доля энергии до 4.5 кГц. */
function analyzeBark(samples, rate) {
  let peak = 0;
  let peakAt = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) {
      peak = a;
      peakAt = i;
    }
  }
  // Огибающая среднеквадратичной громкости по окнам 10 мс; слоги — отрезки выше −20 дБ от пика,
  // разделённые паузой не короче 20 мс (отзвук комнаты между слогами ниже порога)
  const window = Math.round(rate * 0.01);
  const envelope = [];
  for (let i = 0; i + window <= samples.length; i += window) {
    let energy = 0;
    for (let k = 0; k < window; k++) energy += samples[i + k] ** 2;
    envelope.push(Math.sqrt(energy / window));
  }
  const threshold = peak * 10 ** (-20 / 20);
  let syllables = 0;
  let silent = Infinity;
  let firstLoud = -1;
  let lastLoud = -1;
  for (const [index, value] of envelope.entries()) {
    if (value > threshold) {
      if (silent >= 2) syllables++;
      silent = 0;
      if (firstLoud < 0) firstLoud = index;
      lastLoud = index;
    } else {
      silent++;
    }
  }
  const size = 2 ** 16;
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  real.set(samples.subarray(0, Math.min(samples.length, size)));
  fft(real, imag);
  let weighted = 0;
  let total = 0;
  let warm = 0;
  for (let k = 0; k < size / 2; k++) {
    const power = real[k] ** 2 + imag[k] ** 2;
    const hz = (k * rate) / size;
    weighted += hz * power;
    total += power;
    if (hz < 4500) warm += power;
  }
  return {
    peak,
    duration: ((lastLoud - firstLoud + 1) * window) / rate,
    syllables,
    centroid: total ? weighted / total : 0,
    warmShare: total ? warm / total : 0,
    peakAt: peakAt / rate,
  };
}

/** Точка на груди щенка (в окне): по центру, в нижней трети силуэта. */
const chestPoint = (rect) => ({ x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.62 });

const WIDGET_RECT = () => {
  const r = document.querySelector('[data-puppy3d]').getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
};

/** Прокручивает анимацию шагами и собирает позу на каждом шаге, пока условие не выполнится. */
async function collect(page, { until, max = 6, every = FRAME }) {
  return page.evaluate(
    ([source, step, limit]) => {
      const api = window.__dlPuppy;
      const done = new Function(`return (${source})`)();
      const poses = [];
      for (let t = 0; t < limit; t += step) {
        api.step(step);
        const pose = api.pose();
        // Мячик: положение в мире → нормализованные координаты холста
        pose.ballNdc = pose.ball ? api.project(pose.ball.x, pose.ball.y, pose.ball.z) : null;
        poses.push(pose);
        if (done(pose, poses)) break;
      }
      api.draw();
      return poses;
    },
    [until.toString(), every, max],
  );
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
  // Чанки Three.js (по содержимому и по имени): пока щенок выключен, страница их не загружает
  const assetsDir = join(dist, '_astro');
  const chunkNames = [];
  for (const file of existsSync(assetsDir) ? await readdir(assetsDir) : []) {
    if (!file.endsWith('.js')) continue;
    const text = await readFile(join(assetsDir, file), 'utf8');
    if (text.includes('THREE.WebGLRenderer') || file.startsWith('three.')) chunkNames.push(file);
  }

  const { server, url } = await serve();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    // WebGL в headless Chrome идёт через программный рендерер (SwiftShader)
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
  const labels = {};
  try {
    for (const viewport of VIEWPORTS) {
      for (const locale of LOCALES) {
        const tag = `${viewport.name} ${viewport.width}×${viewport.height} /${locale}/`;
        console.log(`\n[${tag}]`);
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: viewport.scale,
          hasTouch: viewport.touch,
          isMobile: viewport.touch,
        });
        const page = await context.newPage();
        await page.addInitScript({ content: AUDIO_PROBE });
        const problems = watch(page, chunkNames);
        await page.goto(`${url}/${locale}/`, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => window.__dlPuppy?.stats().ready === true, null, { timeout: 60000 });

        // --- 1. Консоль, сеть, WebGL
        const stats = await page.evaluate(() => window.__dlPuppy.stats());
        const stage = stats.stage;
        record(
          '1. WebGL2-контекст создан, сцена рисует',
          stage?.gl === 'webgl2' && stage.calls >= 40 && stage.triangles >= 5000,
          `${stage?.gl}, ${stage?.calls} вызовов отрисовки, ${stage?.triangles} треугольников; GPU: ${stage?.gpu}`,
        );
        record(
          '1. devicePixelRatio ограничен двумя, холст размером с контейнер',
          stage?.dpr === Math.min(viewport.scale, 2) && stage?.width === viewport.size[0] && stage?.height === viewport.size[1],
          `dpr ${stage?.dpr} (экран ${viewport.scale}), холст ${stage?.width}×${stage?.height}`,
        );
        // Естественный цикл: кадры идут, пока вкладка видима
        const before = await page.evaluate(() => window.__dlPuppy.stats().frames);
        await page.waitForTimeout(1200);
        const after = await page.evaluate(() => window.__dlPuppy.stats().frames);
        record('1. анимация идёт в requestAnimationFrame', after > before, `${after - before} кадров за 1.2 с (программный WebGL)`);
        // Дальше анимацию ведёт тест: детерминированные шаги по 1/60 с
        await page.evaluate(() => {
          window.__dlPuppy.pause();
          window.__dlPuppy.step(0.5);
          window.__dlPuppy.draw();
        });

        // --- 3. Геометрия (до взаимодействий)
        const rect = await page.evaluate(WIDGET_RECT);
        const layout = await page.evaluate(() => {
          const style = (selector) => getComputedStyle(document.querySelector(selector));
          const button = (selector) => {
            const r = document.querySelector(selector).getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
          };
          const hit = document.querySelector('[data-puppy-hit]');
          const points = (hit.style.clipPath.match(/%/g) ?? []).length / 2;
          return {
            widget: style('[data-puppy3d]').pointerEvents,
            canvas: style('[data-puppy3d-canvas]').pointerEvents,
            sparks: style('[data-puppy-sparks]').pointerEvents,
            hit: style('[data-puppy-hit]').pointerEvents,
            ball: style('[data-ball]').pointerEvents,
            sound: style('[data-puppy-sound]').pointerEvents,
            hitHidden: hit.hidden,
            hitPoints: points,
            hitLabel: hit.getAttribute('aria-label'),
            ballLabel: document.querySelector('[data-ball]').getAttribute('aria-label'),
            soundLabel: document.querySelector('[data-puppy-sound]').getAttribute('aria-label'),
            soundPressed: document.querySelector('[data-puppy-sound]').getAttribute('aria-pressed'),
            ballRect: button('[data-ball]'),
            soundButton: button('[data-puppy-sound]'),
            cluster: button('.decor__cluster'),
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
          };
        });
        record(
          '3. контейнер в правом нижнем углу, размер по брейкпоинту',
          Math.abs(rect.width - viewport.size[0]) < 0.6 &&
            Math.abs(rect.height - viewport.size[1]) < 0.6 &&
            rect.left > layout.innerWidth * 0.35 &&
            layout.innerHeight - rect.bottom >= 0 &&
            layout.innerHeight - rect.bottom <= 20 &&
            rect.right <= layout.innerWidth,
          `${rect.width.toFixed(0)}×${rect.height.toFixed(0)} px, правый край на ${(layout.innerWidth - rect.right).toFixed(0)} px, нижний на ${(layout.innerHeight - rect.bottom).toFixed(0)} px от кромок окна`,
        );
        record('3. нет горизонтальной прокрутки', layout.scrollWidth <= layout.innerWidth, `scrollWidth ${layout.scrollWidth} ≤ ${layout.innerWidth}`);
        const buttonsClear =
          layout.ballRect.right < rect.left + rect.width * 0.28 &&
          layout.soundButton.right < rect.left + rect.width * 0.28 &&
          layout.soundButton.top > rect.top + rect.height * 0.35 &&
          layout.soundButton.bottom <= layout.ballRect.top - 6 &&
          layout.cluster.left >= rect.right - 0.5;
        record('3. кнопки столбиком у левого края, не наезжают на щенка и на панель управления', buttonsClear, `мячик x ${layout.ballRect.left.toFixed(0)}–${layout.ballRect.right.toFixed(0)}, y ${layout.ballRect.top.toFixed(0)}–${layout.ballRect.bottom.toFixed(0)}; динамик y ${layout.soundButton.top.toFixed(0)}–${layout.soundButton.bottom.toFixed(0)}; панель с x ${layout.cluster.left.toFixed(0)}`);
        record(
          '3. фон пропускает клики, кликабельны только силуэт и кнопки',
          [layout.widget, layout.canvas, layout.sparks].every((value) => value === 'none') && [layout.hit, layout.ball, layout.sound].every((value) => value === 'auto'),
          `none: контейнер, холст, искорки; auto: силуэт, мячик, динамик`,
        );
        record('3. кнопка силуэта обрезана контуром модели', !layout.hitHidden && layout.hitPoints >= 12, `${layout.hitPoints} точек полигона clip-path`);
        labels[locale] = [layout.hitLabel, layout.ballLabel, layout.soundLabel];
        record('3. подписи кнопок на языке страницы', layout.hitLabel.length > 8 && layout.ballLabel.length > 3 && layout.soundLabel.length > 8, `«${layout.hitLabel}» / «${layout.ballLabel}» / «${layout.soundLabel}»`);
        record('3. звук включён по умолчанию, кнопка динамика нажата', layout.soundPressed === 'true', `aria-pressed=${layout.soundPressed}`);

        // Клик сквозь прозрачный угол: над правым ухом, у верхней кромки контейнера
        const corner = await page.evaluate((r) => {
          const probe = document.createElement('button');
          probe.id = 'probe-under-puppy';
          probe.textContent = 'probe';
          probe.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:1;padding:0;border:0;background:transparent;color:transparent;pointer-events:auto`;
          document.body.append(probe);
          window.__probeClicks = 0;
          probe.addEventListener('click', () => window.__probeClicks++);
          return { x: r.right - 3, y: r.top + 3 };
        }, rect);
        await page.mouse.click(corner.x, corner.y);
        const cornerResult = await page.evaluate(() => ({ clicks: window.__probeClicks, state: document.querySelector('[data-puppy3d]').dataset.state }));
        record('3. клик по прозрачному углу контейнера проходит насквозь', cornerResult.clicks === 1 && cornerResult.state === 'idle', `зонд под контейнером получил ${cornerResult.clicks} клик(а), состояние щенка «${cornerResult.state}»`);
        await page.evaluate(() => document.querySelector('#probe-under-puppy')?.remove());

        // --- 2. Картинка: пиксели холста с настоящей альфой
        const clip = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
        const pngA = await canvasPng(page);
        const frameA = await analyze(pngA);
        const box = frameA.box;
        record(
          '2. щенок на холсте: непрозрачные пиксели, силуэт не обрезан кромками',
          frameA.share >= OPAQUE_MIN && frameA.share <= OPAQUE_MAX && box.left >= 1 && box.right <= frameA.width - 2 && box.top >= 1 && box.bottom <= frameA.height - 2,
          `${(frameA.share * 100).toFixed(1)}% площади холста (норма ${(OPAQUE_MIN * 100).toFixed(0)}–${(OPAQUE_MAX * 100).toFixed(0)}%), силуэт x ${box.left}–${box.right}, y ${box.top}–${box.bottom} из ${frameA.width}×${frameA.height} (×${stage.dpr})`,
        );
        record('2. модель объёмная: широкий диапазон яркости (свет и тень)', frameA.p95 - frameA.p5 >= 90 && frameA.sigma >= 18, `яркость p5–p95 ${frameA.p5.toFixed(0)}–${frameA.p95.toFixed(0)}, σ ${frameA.sigma.toFixed(0)}`);
        // В покое движение намеренно едва заметно (дыхание, кончик хвоста), поэтому копим разницу,
        // пока не попадём на моргание — оно случается раз в 2–5 с
        let changed = 0;
        let lived = 0;
        for (let t = 0; t <= 3.5 && changed <= 0.004; t += 0.35) {
          await page.evaluate(() => window.__dlPuppy.step(0.35));
          lived += 0.35;
          changed = diff(frameA, await analyze(await canvasPng(page))) / frameA.opaque;
        }
        record('2. анимация живая: кадры в покое отличаются (дыхание, моргание, хвост)', changed > 0.004, `${(changed * 100).toFixed(1)}% пикселей щенка изменилось за ${lived.toFixed(1)} с`);
        // Контраст — на настоящих поверхностях сайта. В конце страницы под щенком светлый камень фона
        // (подвал выше), затем под него подкладывается тёмная панель цвета --bg-dark
        const pngStill = await canvasPng(page);
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        await page.waitForTimeout(250);
        const light = await screenContrast(page, clip, pngStill);
        record(
          '2. на светлом фоне сайта щенок тёмный и контрастен',
          light.puppy < light.around - 50 && light.darkShare >= 0.45,
          `щенок ${light.puppy.toFixed(0)} против фона ${light.around.toFixed(0)}; ${(light.darkShare * 100).toFixed(0)}% силуэта темнее фона на 60+`,
        );
        await page.evaluate(() => {
          const plate = document.createElement('div');
          plate.id = 'dark-under';
          plate.style.cssText = 'position:fixed;inset:auto 0 0 0;height:40vh;z-index:50;background:var(--bg-dark)';
          document.body.append(plate);
        });
        const dark = await screenContrast(page, clip, pngStill);
        record(
          '2. на тёмной панели щенок читается: светлые части и контровой свет',
          dark.puppy > dark.around + 12 && dark.brightShare >= 0.15,
          `щенок ${dark.puppy.toFixed(0)} против панели ${dark.around.toFixed(0)}; ${(dark.brightShare * 100).toFixed(0)}% силуэта светлее панели на 40+`,
        );
        await page.evaluate(() => {
          document.querySelector('#dark-under')?.remove();
          window.scrollTo({ top: 0, behavior: 'instant' });
        });
        await page.waitForTimeout(150);

        if (shotsDir) {
          // Правый нижний угол целиком — как его видит посетитель, — и сам контейнер щенка
          const corner = {
            x: Math.max(0, layout.innerWidth - Math.min(520, layout.innerWidth)),
            y: Math.max(0, layout.innerHeight - 250),
            width: Math.min(520, layout.innerWidth),
            height: Math.min(250, layout.innerHeight),
          };
          await page.screenshot({ path: join(shotsDir, `corner-${viewport.name}-${locale}.png`), clip: corner });
          await page.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-idle.png`), clip });
        }

        // --- 4. Поведение
        const chest = chestPoint(rect);
        const sound = () => audio(page);
        if (viewport.touch) {
          // Телефон: наведения нет; первое касание — только внимание
          await page.touchscreen.tap(chest.x, chest.y);
          const first = await collect(page, { until: (pose) => pose.earLift > 0.9 });
          const audioAfterFirst = await sound();
          record(
            '4. телефон: первое касание привлекает внимание — без прыжка и без звука',
            first.at(-1)?.state === 'attentive' && first.at(-1)?.earLift > 0.9 && first.every((pose) => pose.lift === 0) && audioAfterFirst.contexts === 0,
            `состояние «${first.at(-1)?.state}», уши ${first.at(-1)?.earLift.toFixed(2)}, AudioContext: ${audioAfterFirst.contexts}`,
          );
        } else {
          // Десктоп: наведение — ATTENTIVE
          await page.mouse.move(chest.x, chest.y);
          const attentive = await collect(page, { until: (pose) => pose.earLift > 0.9 });
          const pose = attentive.at(-1);
          const tailMax = Math.max(...pose.tail.map(Math.abs));
          const audioAfterHover = await sound();
          record(
            '4. наведение: ATTENTIVE — уши подняты, голова набок, язык высунут, хвост виляет',
            pose.state === 'attentive' && pose.earLift > 0.9 && pose.tongue > 0.9 && Math.abs(pose.headRoll) > 0.08 && tailMax > 0.08 && pose.jaw > 0.1,
            `состояние «${pose.state}», уши ${pose.earLift.toFixed(2)}, наклон головы ${pose.headRoll.toFixed(3)} рад, язык ${pose.tongue.toFixed(2)}, размах хвоста ${tailMax.toFixed(3)} рад`,
          );
          record('4. наведение проходит без звука', audioAfterHover.contexts === 0 && audioAfterHover.oscillators === 0, `AudioContext: ${audioAfterHover.contexts}, осцилляторов: ${audioAfterHover.oscillators}`);
          // Голова следит за курсором
          const yawAt = async (dx) => {
            await page.mouse.move(chest.x + dx, chest.y);
            return page.evaluate(() => {
              window.__dlPuppy.step(0.6);
              return window.__dlPuppy.pose().headYaw;
            });
          };
          const yawRight = await yawAt(rect.width * 0.2);
          const yawLeft = await yawAt(-rect.width * 0.2);
          record('4. при внимании голова следит за курсором', yawRight - yawLeft > 0.06, `yaw ${yawLeft.toFixed(3)} → ${yawRight.toFixed(3)} рад (курсор слева → справа)`);
          await page.mouse.move(2, 2);
          const calmed = await collect(page, { until: (pose) => pose.state === 'idle' && pose.earLift < 0.01 && pose.tongue === 0 });
          record('4. курсор ушёл: щенок спокойно возвращается в IDLE', calmed.at(-1)?.state === 'idle' && calmed.at(-1)?.earLift < 0.01 && calmed.at(-1)?.tongue === 0, `${calmed.length} шагов (${((calmed.length / 60)).toFixed(1)} с), уши ${calmed.at(-1)?.earLift.toFixed(4)}, язык ${calmed.at(-1)?.tongue}`);
        }

        /** Нажатие по щенку: касание на телефоне, клик мышью на десктопе (курсор сразу уходит —
         *  иначе наведение удерживает состояние ATTENTIVE). */
        const press = async () => {
          if (viewport.touch) await page.touchscreen.tap(chest.x, chest.y);
          else {
            await page.mouse.click(chest.x, chest.y);
            await page.mouse.move(2, 2);
          }
        };
        // Нажатие (касание) по щенку: EXCITED + ровно один лай
        const audioBefore = await sound();
        await press();
        const jump = await collect(page, { until: (pose) => pose.state === 'idle', max: 6 });
        const audioAfter = await sound();
        const maxLift = Math.max(...jump.map((pose) => pose.lift));
        // Два движения челюсти: считаем переходы через 0.25 вверх
        let jawOpens = 0;
        let wasOpen = false;
        for (const pose of jump) {
          const open = pose.jaw > 0.25;
          if (open && !wasOpen) jawOpens++;
          wasOpen = open;
        }
        const finite = jump.every((pose) => Object.values(pose).every((value) => (typeof value === 'number' ? Number.isFinite(value) : true)));
        const final = jump.at(-1);
        const barks = (audioAfter.oscillators - audioBefore.oscillators) / OSCILLATORS_PER_BARK;
        record(
          '4. нажатие: EXCITED — прыжок, два движения челюсти, возврат в IDLE',
          jump[0]?.state === 'excited' && maxLift > 0.25 && jawOpens >= 2 && final?.state === 'idle' && final?.lift === 0 && final?.squash === 0,
          `высота прыжка ${maxLift.toFixed(3)}, открытий челюсти ${jawOpens}, состояние «${final?.state}», lift ${final?.lift}`,
        );
        record(
          '4. звук: один лай на нажатие, AudioContext создан только сейчас',
          audioAfter.contexts === audioBefore.contexts + 1 && barks === 1,
          `AudioContext ${audioBefore.contexts} → ${audioAfter.contexts}, лаёв ${barks}, состояние контекста «${audioAfter.state ?? '?'}»`,
        );
        record('4. за прыжок ни одного NaN в позе', finite, `${jump.length} шагов`);
        const sparks = await page.evaluate(() => document.querySelectorAll('[data-puppy-sparks] .spark').length);
        record('4. искорки после нажатия', sparks >= 2, `искорок в DOM ${sparks}`);
        if (shotsDir && viewport.name !== 'tablet') {
          await page.evaluate(() => {
            window.__dlPuppy.pause();
            window.__dlPuppy.step(4);
          });
          const again = chestPoint(await page.evaluate(WIDGET_RECT));
          await press();
          await page.evaluate(() => {
            window.__dlPuppy.step(0.22);
            window.__dlPuppy.draw();
          });
          await page.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-excited.png`), clip: { x: rect.left - 20, y: rect.top - 50, width: rect.width + 40, height: rect.height + 60 } });
          await page.evaluate(() => window.__dlPuppy.step(4));
        }

        // Три быстрых нажатия подряд
        const rapidBefore = await sound();
        for (let i = 0; i < 3; i++) {
          if (viewport.touch) await page.touchscreen.tap(chest.x, chest.y);
          else await page.mouse.click(chest.x, chest.y);
          await page.evaluate(() => window.__dlPuppy.step(0.07));
        }
        await page.mouse.move(2, 2);
        const rapid = await collect(page, { until: (pose) => pose.state === 'idle', max: 8 });
        const rapidAfter = await sound();
        const rapidFinite = rapid.every((pose) => Object.values(pose).every((value) => (typeof value === 'number' ? Number.isFinite(value) : true)));
        record(
          '4. три нажатия подряд — без сбоя, ровно дома',
          rapidFinite && rapid.at(-1)?.state === 'idle' && rapid.at(-1)?.lift === 0 && rapid.at(-1)?.squash === 0,
          `${rapid.length} шагов, состояние «${rapid.at(-1)?.state}», lift ${rapid.at(-1)?.lift}, лаёв ${(rapidAfter.oscillators - rapidBefore.oscillators) / OSCILLATORS_PER_BARK} (чаще чем раз в 0.22 с щенок не лает)`,
        );

        // Выключенный звук: щенок радуется молча
        await page.evaluate(() => {
          window.__dlPuppy.step(3);
          document.querySelector('[data-puppy-sound]').click();
        });
        const mutedBefore = await sound();
        const pressed = await page.evaluate(() => document.querySelector('[data-puppy-sound]').getAttribute('aria-pressed'));
        await press();
        const muted = await collect(page, { until: (pose) => pose.state === 'idle', max: 6 });
        const mutedAfter = await sound();
        record(
          '4. звук выключен: прыжок есть, лая нет',
          pressed === 'false' && Math.max(...muted.map((pose) => pose.lift)) > 0.25 && mutedAfter.oscillators === mutedBefore.oscillators,
          `aria-pressed=${pressed}, высота ${Math.max(...muted.map((pose) => pose.lift)).toFixed(3)}, новых осцилляторов ${mutedAfter.oscillators - mutedBefore.oscillators}`,
        );
        await page.evaluate(() => document.querySelector('[data-puppy-sound]').click());
        const restored = await page.evaluate(() => document.querySelector('[data-puppy-sound]').getAttribute('aria-pressed'));
        record('4. звук снова включён', restored === 'true', `aria-pressed=${restored}`);

        // Игра с мячиком: полный цикл, шаг за шагом
        for (const game of [1, 2]) {
          const fetchBefore = await sound();
          await page.evaluate(() => {
            window.__dlPuppy.step(3);
            document.querySelector('[data-ball]').click();
          });
          const disabledAtStart = await page.evaluate(() => document.querySelector('[data-ball]').disabled);
          const game2 = await collect(page, { until: (pose, all) => all.length > 30 && pose.state === 'idle', max: 6 });
          const fetchAfter = await sound();
          const states = [...new Set(game2.map((pose) => pose.state))];
          const expected = ['fetch:throw', 'fetch:bounce', 'fetch:catch', 'fetch:return', 'idle'];
          const inFrame = game2.every((pose) => !pose.ballNdc || (Math.abs(pose.ballNdc[0]) <= 0.94 && Math.abs(pose.ballNdc[1]) <= 0.94));
          const maxL = Math.max(...game2.map((pose) => pose.pawL));
          const maxR = Math.max(...game2.map((pose) => pose.pawR));
          const ballSamples = game2.filter((pose) => pose.ball).length;
          const end = game2.at(-1);
          const side = game === 1 ? maxL : maxR;
          const other = game === 1 ? maxR : maxL;
          record(
            `4. мячик ${game}: бросок → отскоки → ловля лапой → возврат → IDLE`,
            disabledAtStart && expected.every((state) => states.includes(state)) && states.at(-1) === 'idle' && side > 0.95 && other < 0.01,
            `шаги: ${states.join(' → ')}; лапа ${side.toFixed(2)} (вторая ${other.toFixed(2)})`,
          );
          record(
            '4. мячик всё время в кадре, летит и падает на землю',
            inFrame && ballSamples > 40 && end?.ball === null,
            `${ballSamples} шагов с мячиком внутри холста; в конце мячик спрятан`,
          );
          record('4. игра с мячиком проходит без звука', fetchAfter.oscillators === fetchBefore.oscillators, `новых осцилляторов ${fetchAfter.oscillators - fetchBefore.oscillators}`);
          const buttonAfter = await page.evaluate(() => document.querySelector('[data-ball]').disabled);
          record('4. кнопка мячика снова работает', !buttonAfter && end?.lift === 0, `кнопка ${buttonAfter ? 'заблокирована' : 'активна'}, lift ${end?.lift}`);
          if (shotsDir && game === 2 && viewport.name !== 'tablet') {
            await page.evaluate(() => {
              document.querySelector('[data-ball]').click();
              window.__dlPuppy.step(0.33);
              window.__dlPuppy.draw();
            });
            await page.screenshot({ path: join(shotsDir, `puppy-${viewport.name}-${locale}-fetch.png`), clip: { x: rect.left - 20, y: rect.top - 50, width: rect.width + 40, height: rect.height + 60 } });
            await page.evaluate(() => window.__dlPuppy.step(4));
          }
        }

        // --- 3 (продолжение). В конце страницы под щенком нет текста
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(250);
        const covered = await page.evaluate((r) => {
          const hits = [];
          for (let fx = 0.1; fx < 1; fx += 0.2) {
            for (let fy = 0.1; fy < 1; fy += 0.2) {
              for (const element of document.elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy)) {
                if (element.closest('.decor')) continue;
                // Текст (и ссылки-кнопки) содержимого и подвала под контейнером
                if (element.matches('main p, main h1, main h2, main h3, main a, main button, footer p, footer a') || element.closest('p, h1, h2, h3, a, button')) {
                  hits.push(`${element.tagName.toLowerCase()}: ${(element.textContent ?? '').trim().slice(0, 24)}`);
                  break;
                }
              }
            }
          }
          return [...new Set(hits)];
        }, rect);
        record('3. в конце страницы под щенком нет текста', covered.length === 0, covered.length ? `под щенком: ${covered.join(' | ')}` : 'свободно');

        // --- 5. Переключатель «Оформление»
        await page.evaluate(() => {
          window.scrollTo(0, 0);
          window.__dlPuppy.resume();
        });
        const framesOn = await page.evaluate(async () => {
          const start = window.__dlPuppy.stats().frames;
          await new Promise((resolve) => setTimeout(resolve, 1000));
          return window.__dlPuppy.stats().frames - start;
        });
        await page.click('[data-panel-open]');
        await page.waitForSelector('[data-panel]:not([hidden])');
        const dogSwitch = 'label.decor__switch:has(input[data-setting="dog"])';
        await page.click(dogSwitch);
        const off = await page.evaluate(async () => {
          await new Promise((resolve) => setTimeout(resolve, 400));
          const start = window.__dlPuppy.stats().frames;
          await new Promise((resolve) => setTimeout(resolve, 700));
          return {
            on: document.documentElement.classList.contains('dog-on'),
            display: getComputedStyle(document.querySelector('[data-puppy3d]')).display,
            frames: window.__dlPuppy.stats().frames - start,
            pressed: document.querySelector('[data-dog-toggle]').getAttribute('aria-pressed'),
          };
        });
        record(
          '5. переключатель «Щенок»: виджет скрыт, кадры остановлены',
          framesOn > 0 && !off.on && off.display === 'none' && off.frames === 0 && off.pressed === 'false',
          `до выключения ${framesOn} кадров за 1 с; после: dog-on=${off.on}, display=${off.display}, кадров ${off.frames} за 0.7 с, aria-pressed=${off.pressed}`,
        );
        await page.click(dogSwitch);
        const on = await page.evaluate(async () => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          const start = window.__dlPuppy.stats().frames;
          await new Promise((resolve) => setTimeout(resolve, 1000));
          return {
            on: document.documentElement.classList.contains('dog-on'),
            display: getComputedStyle(document.querySelector('[data-puppy3d]')).display,
            frames: window.__dlPuppy.stats().frames - start,
            state: document.querySelector('[data-puppy3d]').dataset.state,
          };
        });
        record('5. повторное включение: щенок вернулся и дышит', on.on && on.display === 'block' && on.frames > 0 && on.state === 'idle', `dog-on=${on.on}, display=${on.display}, кадров ${on.frames} за 1 с, state=${on.state}`);
        // Переключатель звука в панели — тот же, что и кнопка динамика
        await page.click('label.decor__switch:has(input[data-setting="sound"])');
        const soundSwitch = await page.evaluate(() => ({
          checked: document.querySelector('input[data-setting="sound"]').checked,
          pressed: document.querySelector('[data-puppy-sound]').getAttribute('aria-pressed'),
          stats: window.__dlPuppy.stats().sound,
        }));
        await page.click('label.decor__switch:has(input[data-setting="sound"])');
        record('5. переключатель «Звук щенка» в панели синхронен кнопке динамика', !soundSwitch.checked && soundSwitch.pressed === 'false' && soundSwitch.stats === false, `переключатель ${soundSwitch.checked ? 'вкл' : 'выкл'}, aria-pressed=${soundSwitch.pressed}`);

        // --- 1 (итог по странице): консоль и сеть
        await page.evaluate(() => window.__dlPuppy.pause());
        const pageProblems = problems();
        record('1. чанк Three.js загружен лениво, когда щенок включён', pageProblems.requested.length >= 2, `${[...new Set(pageProblems.requested)].map((request) => request.split('/').at(-1)).join(', ')}`);
        record('1. console.error, pageerror и сбои сети — 0', pageProblems.problems.length === 0, pageProblems.problems.length ? pageProblems.problems.slice(0, 5).join(' | ') : 'чисто');
        await context.close();
      }
    }

    // Подписи различаются по языкам
    const [ru, en, es] = LOCALES.map((locale) => (labels[locale] ?? []).join('|'));
    record('3. подписи кнопок переведены (различаются в ru / en / es)', Boolean(ru && en && es) && new Set([ru, en, es]).size === 3, `«${labels.ru?.[1]}» / «${labels.en?.[1]}» / «${labels.es?.[1]}»`);

    // --- 5. prefers-reduced-motion
    console.log('\n[reduced motion desktop 1440×900 /ru/]');
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      const problems = watch(page, chunkNames);
      await page.goto(`${url}/ru/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1500);
      const reduced = await page.evaluate(() => ({
        on: document.documentElement.classList.contains('dog-on'),
        display: getComputedStyle(document.querySelector('[data-puppy3d]')).display,
        note: document.querySelector('[data-note]').textContent,
      }));
      const seen = problems();
      record('5. reduced-motion: щенок не показывается, Three.js не загружается', !reduced.on && reduced.display === 'none' && seen.requested.length === 0, `dog-on=${reduced.on}, display=${reduced.display}, запросов Three.js ${seen.requested.length}; заметка: «${reduced.note}»`);
      const reducedProblems = seen.problems;
      record('1. reduced-motion: ошибок в консоли нет', reducedProblems.length === 0, reducedProblems.length ? reducedProblems.slice(0, 5).join(' | ') : 'чисто');
      await context.close();
    }

    // --- 5. Без data-puppy-debug диагностика не попадает на window
    console.log('\n[без отладочного атрибута desktop 1440×900 /ru/?clean=1]');
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const problems = watch(page, chunkNames);
      await page.goto(`${url}/ru/?clean=1`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.querySelector('[data-puppy3d]').dataset.ready !== undefined, null, { timeout: 30000 });
      const clean = await page.evaluate(() => ({
        debug: typeof window.__dlPuppy,
        ready: document.querySelector('[data-puppy3d]').dataset.ready,
        state: document.querySelector('[data-puppy3d]').dataset.state,
      }));
      const seen = problems();
      record('5. в обычном режиме window.__dlPuppy нет, щенок при этом работает', clean.debug === 'undefined' && clean.ready === '' && clean.state === 'idle', `typeof window.__dlPuppy = ${clean.debug}, data-ready, state=${clean.state}`);
      record('1. обычный режим: ошибок в консоли нет', seen.problems.length === 0, seen.problems.length ? seen.problems.slice(0, 5).join(' | ') : 'чисто');
      await context.close();
    }

    // --- 5. WebGL недоступен (браузер без WebGL2, отключённый драйвер): виджет сворачивается,
    // панель «Оформление» продолжает работать, страница не ломается
    console.log('\n[без WebGL desktop 1440×900 /ru/]');
    {
      const noGl = await chromium.launch({ executablePath, headless: true, args: ['--disable-webgl', '--disable-webgl2', '--disable-gpu'] });
      try {
        const context = await noGl.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const problems = [];
        page.on('console', (message) => {
          // Предупреждение самого виджета («браузер не дал WebGL») здесь ожидается
          if (/не дал WebGL/.test(message.text())) return;
          if (message.type() === 'error' || message.type() === 'warning') problems.push(`console.${message.type()}: ${message.text()}`);
        });
        page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
        await page.goto(`${url}/ru/`, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => document.querySelector('[data-puppy3d]').dataset.failed !== undefined, null, { timeout: 30000 }).catch(() => {});
        const broken = await page.evaluate(() => ({
          failed: document.querySelector('[data-puppy3d]').dataset.failed !== undefined,
          width: document.querySelector('[data-puppy3d]').getBoundingClientRect().width,
          on: document.documentElement.classList.contains('dog-on'),
          ballDisabled: document.querySelector('[data-ball]').disabled,
          clusterRight: document.querySelector('.decor__cluster').getBoundingClientRect().right,
          innerWidth: window.innerWidth,
        }));
        await page.click('[data-panel-open]');
        const panelOpens = await page.evaluate(() => !document.querySelector('[data-panel]').hidden);
        record(
          '5. без WebGL: виджет сворачивается, пустого места не остаётся',
          broken.failed && broken.width === 0 && broken.ballDisabled && broken.innerWidth - broken.clusterRight <= 16,
          `data-failed=${broken.failed}, ширина контейнера ${broken.width}px, панель управления у правой кромки (${(broken.innerWidth - broken.clusterRight).toFixed(0)} px)`,
        );
        record('5. без WebGL: меню «Оформление» работает, ошибок в консоли нет', panelOpens && problems.length === 0, problems.length ? problems.slice(0, 3).join(' | ') : 'панель открывается, чисто');
        await context.close();
      } finally {
        await noGl.close();
      }
    }

    // --- 6. Голос: офлайн-рендер «тяф-гав»
    console.log('\n[голос]');
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${url}/ru/`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => window.__dlPuppy?.stats().ready === true, null, { timeout: 60000 });
      const samples = Float32Array.from(await page.evaluate(() => window.__dlPuppy.renderBark()));
      const bark = analyzeBark(samples, 48000);
      record('6. лай слышимый и без клиппинга', bark.peak > 0.05 && bark.peak <= 0.95, `пик ${bark.peak.toFixed(3)} (норма 0.05–0.95)`);
      record('6. два слога «тяф-гав» короче секунды', bark.syllables === 2 && bark.duration > 0.2 && bark.duration < 0.6, `слогов ${bark.syllables}, звучит ${bark.duration.toFixed(2)} с`);
      record('6. тёплый спектр: центр тяжести 0.7–3.0 кГц, почти вся энергия ниже 4.5 кГц', bark.centroid >= 700 && bark.centroid <= 3000 && bark.warmShare >= 0.9, `центр спектра ${bark.centroid.toFixed(0)} Гц, ${(bark.warmShare * 100).toFixed(1)}% энергии ниже 4.5 кГц`);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\nИтог: ${results.length - failures} из ${results.length} проверок пройдено.`);
  if (failures) process.exit(1);
}

await run();
