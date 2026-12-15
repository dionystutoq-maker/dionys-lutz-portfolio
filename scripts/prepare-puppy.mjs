#!/usr/bin/env node
/**
 * Щенок для интерактивного виджета внизу страницы.
 *
 * Источник — фото щенка на белом фоне в корне проекта (по умолчанию photo_2026-12-15_14-20-32.jpg).
 * Скрипт готовит из него два растровых файла с альфа-каналом и общий для них холст:
 *
 *   public/puppy.png         щенок без фона (фон и тень удалены, кромка шерсти без белой каёмки)
 *   public/puppy-shadow.png  контактная тень под лапами: цвет rgba(15, 25, 20), максимум непрозрачности 0.28
 *   src/lib/puppy.ts         размеры холста, положение щенка на нём, точка рта и контур для клика
 *
 * Как удаляется фон. Заливка (flood fill) идёт от всех краёв кадра и проходит только по «фоновым»
 * пикселям: почти белым либо светлым, малохроматичным и гладким (тень на полу; гладкость — это
 * отсутствие фактуры: средний модуль второй производной яркости в окне 5×5, у шерсти он в разы больше).
 * Внутри контура заливка оказаться не может — мордочка, полоска на лбу, грудка и лапки остаются
 * нетронутыми, даже если шерсть там белая. Кромка: мягкая альфа по размытой маске, цвет кромки
 * очищается от примеси фона (un-matte), уменьшение — по предумноженной альфе, поэтому светлой
 * каёмки на тёмной шерсти нет. Тень остаётся отдельным слоем у лап: на странице она лежит на земле,
 * когда щенок подпрыгивает.
 *
 * Запуск: npm run assets:puppy — после замены исходного фото в корне проекта.
 * Параметры: npm run assets:puppy -- [имя-файла.jpg] [--preview каталог] [--debug каталог]
 *   --preview — готовые PNG на тёмном и светлом фоне (×4 и в реальном масштабе);
 *   --debug   — карта решения (фон / тень / шерсть) в полном разрешении; PUPPY_PROBES="x,y;x,y" — пробы пикселей.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? '') : '';
};
const previewDir = option('--preview');
/** Промежуточная карта решения (фон / тень / шерсть) в полном разрешении. */
const debugDir = option('--debug');
const flagIndexes = new Set(
  ['--preview', '--debug'].flatMap((name) => {
    const index = args.indexOf(name);
    return index >= 0 ? [index, index + 1] : [];
  }),
);
const masterName = args.find((arg, index) => !flagIndexes.has(index) && !arg.startsWith('--')) ?? 'photo_2026-12-15_14-20-32.jpg';
const master = join(root, masterName);

if (!existsSync(master)) {
  console.error(`Нет файла ${master}. Положите фото щенка в корень проекта или укажите имя: npm run assets:puppy -- puppy.jpg`);
  process.exit(1);
}
for (const dir of [previewDir, debugDir]) if (dir) mkdirSync(dir, { recursive: true });

/* ---------- Параметры (в пикселях исходника) ---------- */
/** Светлее этого — белый фон (при любой хроматике); чуть темнее — тоже фон, если почти бесцветный (блик на полу). */
const WHITE = 248;
const WHITE_SOFT = 238;
const WHITE_SOFT_CHROMA = 20;
/** Тень на полу: не черна, малохроматична (тонированной тоже бывает) и гладкая — без фактуры шерсти. */
const SHADOW_MIN = 120;
const SHADOW_CHROMA = 40;
/** Фактура: средний модуль второй производной яркости в окне 5×5. У тени на полу меньше 4, у шерсти больше 15. */
const SHADOW_TEXTURE = 6;
/** Мелкие пятна вне основного контура — шум JPEG, а не шерсть. */
const MIN_COMPONENT = 1500;
/** Отступы холста вокруг щенка: по бокам, сверху и снизу (снизу больше — там тень). */
const PAD_X = 24;
const PAD_TOP = 10;
const PAD_BOTTOM = 56;
/** Ширина холста на выходе: десктоп показывает щенка высотой ~96 px, запас для Retina — более 3×. */
const OUT_WIDTH = 260;
const MAX_BYTES = 80 * 1024;
/** Контактная тень: цвет и максимальная непрозрачность. */
const SHADOW_RGB = [15, 25, 20];
const SHADOW_ALPHA = 0.28;
/** Рот щенка на исходнике — туда «берётся» мячик. */
const MOUTH = { x: 512, y: 470 };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const source = sharp(master).rotate();
const { width: W, height: H } = await source.metadata();
console.log(`Оригинал: ${W}×${H}`);

const raw = await source.clone().removeAlpha().raw().toBuffer();
/* Классификация идёт по слегка сглаженной копии: шум JPEG не должен рвать заливку. */
const soft = await source.clone().removeAlpha().blur(0.7).raw().toBuffer();

const N = W * H;
const lum = new Float32Array(N);
const chroma = new Uint8Array(N);
for (let i = 0, p = 0; i < N; i++, p += 3) {
  const r = soft[p];
  const g = soft[p + 1];
  const b = soft[p + 2];
  lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
}

/* ---------- Заливка от краёв ---------- */
const BG = 1;
const SHADOW = 2;
/** 0 — шерсть, BG — фон, SHADOW — тень на полу. */
const region = new Uint8Array(N);
const queue = new Int32Array(N);

/* Фактура — по несглаженному изображению: средний модуль второй производной яркости в окне 5×5.
   Плавному переходу на полу (рампе) отвечает почти ноль, шерстинкам — десятки. */
const texture = new Float32Array(N);
{
  const R = 2;
  const rawLum = new Float32Array(N);
  for (let i = 0, p = 0; i < N; i++, p += 3) rawLum[i] = 0.2126 * raw[p] + 0.7152 * raw[p + 1] + 0.0722 * raw[p + 2];
  const laplacian = new Float32Array(N);
  for (let i = 1; i < N - 1; i++) {
    const x = i % W;
    if (x === 0 || x === W - 1) continue;
    laplacian[i] = Math.abs(rawLum[i - 1] - 2 * rawLum[i] + rawLum[i + 1]) + Math.abs(rawLum[i - W] - 2 * rawLum[i] + rawLum[i + W]);
  }
  const sum = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let dx = -R; dx <= R; dx++) s += laplacian[y * W + Math.min(W - 1, Math.max(0, x + dx))];
      sum[y * W + x] = s;
    }
  }
  const count = (2 * R + 1) * (2 * R + 1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let dy = -R; dy <= R; dy++) s += sum[Math.min(H - 1, Math.max(0, y + dy)) * W + x];
      texture[y * W + x] = s / count;
    }
  }
}

const isWhite = (i) => lum[i] >= WHITE || (lum[i] >= WHITE_SOFT && chroma[i] <= WHITE_SOFT_CHROMA);
const isShadow = (i) => lum[i] >= SHADOW_MIN && chroma[i] <= SHADOW_CHROMA && texture[i] <= SHADOW_TEXTURE;

/** Обход в ширину: от пикселей края кадра (или от уже отмеченных fromMark) через pass; помечает mark. */
function flood(pass, mark, fromMark) {
  let head = 0;
  let tail = 0;
  if (fromMark) {
    for (let i = 0; i < N; i++) if (region[i] === fromMark) queue[tail++] = i;
  } else {
    const seed = (i) => {
      if (!region[i] && pass(i)) {
        region[i] = mark;
        queue[tail++] = i;
      }
    };
    for (let x = 0; x < W; x++) {
      seed(x);
      seed((H - 1) * W + x);
    }
    for (let y = 0; y < H; y++) {
      seed(y * W);
      seed(y * W + W - 1);
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % W;
    const y = (i - x) / W;
    const visit = (j) => {
      if (region[j] || !pass(j)) return;
      region[j] = mark;
      queue[tail++] = j;
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (y > 0) visit(i - W);
    if (y < H - 1) visit(i + W);
  }
  return tail;
}

// Сначала чистый белый фон, затем от него — тень на полу
flood(isWhite, BG, 0);
flood(isShadow, SHADOW, BG);

/* ---------- Шерсть: оставить только крупные связные области ---------- */
const fur = new Uint8Array(N);
let dropped = 0;
const seen = new Uint8Array(N);
const component = new Int32Array(N);
for (let start = 0; start < N; start++) {
  if (region[start] || seen[start]) continue;
  let head = 0;
  let tail = 0;
  component[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const i = component[head++];
    const x = i % W;
    const y = (i - x) / W;
    const visit = (j) => {
      if (seen[j] || region[j]) return;
      seen[j] = 1;
      component[tail++] = j;
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (y > 0) visit(i - W);
    if (y < H - 1) visit(i + W);
  }
  if (tail < MIN_COMPONENT) {
    dropped++;
    continue;
  }
  for (let k = 0; k < tail; k++) fur[component[k]] = 1;
}
if (dropped) console.log(`Отброшено мелких пятен вне контура: ${dropped}`);

/* ---------- Холст: щенок + отступы ---------- */
let left = W;
let right = 0;
let top = H;
let bottom = 0;
for (let i = 0; i < N; i++) {
  if (!fur[i]) continue;
  const x = i % W;
  const y = (i - x) / W;
  if (x < left) left = x;
  if (x > right) right = x;
  if (y < top) top = y;
  if (y > bottom) bottom = y;
}
if (right <= left) {
  console.error('На фото не найден контур щенка — проверьте исходник.');
  process.exit(1);
}
const x0 = Math.max(0, left - PAD_X);
const y0 = Math.max(0, top - PAD_TOP);
const x1 = Math.min(W, right + PAD_X + 1);
const y1 = Math.min(H, bottom + PAD_BOTTOM + 1);
const cw = x1 - x0;
const ch = y1 - y0;
const CN = cw * ch;

if (debugDir) {
  // Карта решения: шерсть — белым, тень — серым, фон — чёрным
  const map = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) map.fill(fur[i] ? 255 : region[i] === SHADOW ? 150 : 0, i * 3, i * 3 + 3);
  await sharp(map, { raw: { width: W, height: H, channels: 3 } }).png().toFile(join(debugDir, 'regions.png'));
  const probes = (process.env.PUPPY_PROBES ?? '').split(';').filter(Boolean);
  for (const probe of probes) {
    const [x, y] = probe.split(',').map(Number);
    const i = y * W + x;
    console.log(`  проба (${x}, ${y}): region=${region[i]} fur=${fur[i]} lum=${lum[i].toFixed(0)} chroma=${chroma[i]} texture=${texture[i].toFixed(2)}`);
  }
}
console.log(`Контур щенка: x ${left}–${right}, y ${top}–${bottom}; холст ${cw}×${ch}`);

const at = (x, y) => y * cw + x;
const mask = new Uint8Array(CN);
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) mask[at(x, y)] = fur[(y + y0) * W + (x + x0)];
}

/* ---------- Мягкая кромка: альфа по размытой маске, цвет очищен от фона ---------- */
const maskRaw = Buffer.alloc(CN);
for (let i = 0; i < CN; i++) maskRaw[i] = mask[i] ? 255 : 0;
/** Оттенки серого: sharp отдаёт raw как sRGB (3 канала), поэтому явно возвращаем один канал. */
const grey = (buffer, width, height) => sharp(buffer, { raw: { width, height, channels: 1 } }).toColourspace('b-w');
const alpha = (await grey(maskRaw, cw, ch).blur(0.8).raw().toBuffer({ resolveWithObject: true })).data;

const R = 3;
const color = new Float32Array(CN * 3);
const filled = new Uint8Array(CN);
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const i = at(x, y);
    if (!mask[i]) continue;
    let a = alpha[i] / 255;
    const p = ((y + y0) * W + (x + x0)) * 3;
    if (a >= 0.98) {
      color[i * 3] = raw[p];
      color[i * 3 + 1] = raw[p + 1];
      color[i * 3 + 2] = raw[p + 2];
      filled[i] = 1;
      continue;
    }
    // Цвет под кромкой: средний цвет соседних пикселей фона или тени
    let wr = 0;
    let wg = 0;
    let wb = 0;
    let count = 0;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const n = at(nx, ny);
        if (mask[n]) continue;
        const q = ((ny + y0) * W + (nx + x0)) * 3;
        wr += soft[q];
        wg += soft[q + 1];
        wb += soft[q + 2];
        count++;
      }
    }
    const w = count ? [wr / count, wg / count, wb / count] : [255, 255, 255];
    // Цвет соседней шерсти в глубине контура (полностью непрозрачной)
    let fr = 0;
    let fg = 0;
    let fb = 0;
    let furCount = 0;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const n = at(nx, ny);
        if (!mask[n] || alpha[n] < 250) continue;
        const q = ((ny + y0) * W + (nx + x0)) * 3;
        fr += soft[q];
        fg += soft[q + 1];
        fb += soft[q + 2];
        furCount++;
      }
    }
    const c = [raw[p], raw[p + 1], raw[p + 2]];
    if (furCount) {
      // Кромка тёмной шерсти на светлом полу (или наоборот): доля шерсти в смеси видна по цвету —
      // пиксель, почти совпадающий с фоном, почти прозрачен, даже если размытая маска говорит иное
      const wl = 0.2126 * w[0] + 0.7152 * w[1] + 0.0722 * w[2];
      const fl = (0.2126 * fr + 0.7152 * fg + 0.0722 * fb) / furCount;
      const cl = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      if (Math.abs(wl - fl) >= 60) a = clamp((wl - cl) / (wl - fl), 0.02, 1);
    }
    alpha[i] = Math.round(a * 255);
    const k = Math.max(a, 0.02);
    color[i * 3] = clamp((c[0] - (1 - a) * w[0]) / k, 0, 255);
    color[i * 3 + 1] = clamp((c[1] - (1 - a) * w[1]) / k, 0, 255);
    color[i * 3 + 2] = clamp((c[2] - (1 - a) * w[2]) / k, 0, 255);
    filled[i] = 1;
  }
}

// Размытие выводит альфу и за пределы маски: таким пикселям — цвет ближайшей шерсти, а не фона
for (let pass = 0; pass < 4; pass++) {
  const next = new Float32Array(CN * 3);
  const gained = new Uint8Array(CN);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = at(x, y);
      if (mask[i] || filled[i] || alpha[i] < 3) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
          const n = at(nx, ny);
          if (!filled[n]) continue;
          r += color[n * 3];
          g += color[n * 3 + 1];
          b += color[n * 3 + 2];
          count++;
        }
      }
      if (!count) continue;
      next[i * 3] = r / count;
      next[i * 3 + 1] = g / count;
      next[i * 3 + 2] = b / count;
      gained[i] = 1;
    }
  }
  for (let i = 0; i < CN; i++) {
    if (!gained[i]) continue;
    color[i * 3] = next[i * 3];
    color[i * 3 + 1] = next[i * 3 + 1];
    color[i * 3 + 2] = next[i * 3 + 2];
    filled[i] = 1;
  }
}

/* ---------- Контактная тень ---------- */
let darkest = 255;
let shadowPixels = 0;
const shadowRaw = Buffer.alloc(CN);
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const i = at(x, y);
    const source = (y + y0) * W + (x + x0);
    if (fur[source] || region[source] !== SHADOW) continue;
    const l = lum[source];
    darkest = Math.min(darkest, l);
    shadowRaw[i] = 255;
    shadowPixels++;
  }
}
const shadowFloor = clamp(Math.round(darkest), 150, 200);
for (let i = 0; i < CN; i++) shadowRaw[i] = shadowRaw[i] ? Math.round(clamp((250 - lum[(Math.floor(i / cw) + y0) * W + (i % cw) + x0]) / (250 - shadowFloor), 0, 1) * 255) : 0;
let shadowAlpha = (await grey(shadowRaw, cw, ch).blur(1.6).raw().toBuffer({ resolveWithObject: true })).data;
// Тень остаётся только у лап: выше пола, вниз и по краям холста она плавно тает
const pawBottom = bottom - y0;
const puppyHeight = bottom - top + 1;
const sideFade = 14;
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const i = at(x, y);
    const floor = smoothstep(bottom - 0.17 * puppyHeight, bottom - 0.09 * puppyHeight, y + y0);
    const fadeY = y <= pawBottom ? floor : floor * (1 - smoothstep(pawBottom + 2, ch - 2, y));
    const fadeX = smoothstep(0, sideFade, x) * smoothstep(0, sideFade, cw - 1 - x);
    shadowAlpha[i] = Math.round((shadowAlpha[i] / 255) * fadeY * fadeX * SHADOW_ALPHA * 255);
  }
}
console.log(`Тень: ${shadowPixels} px, темнее всего lum ${shadowFloor}, непрозрачность до ${SHADOW_ALPHA}`);

/* ---------- Уменьшение по предумноженной альфе ---------- */
const scale = OUT_WIDTH / cw;
const ow = OUT_WIDTH;
const oh = Math.round(ch * scale);
const geometry = { width: ow, height: oh, channels: 3 };
const premultiplied = Buffer.alloc(CN * 3);
for (let i = 0; i < CN; i++) {
  const a = alpha[i] / 255;
  premultiplied[i * 3] = Math.round(color[i * 3] * a);
  premultiplied[i * 3 + 1] = Math.round(color[i * 3 + 1] * a);
  premultiplied[i * 3 + 2] = Math.round(color[i * 3 + 2] * a);
}
const [smallPremultiplied, smallAlpha, smallShadow] = await Promise.all([
  sharp(premultiplied, { raw: { ...geometry, width: cw, height: ch } }).resize(ow, oh, { kernel: 'lanczos3' }).raw().toBuffer(),
  grey(alpha, cw, ch).resize(ow, oh, { kernel: 'lanczos3' }).raw().toBuffer(),
  grey(shadowAlpha, cw, ch).resize(ow, oh, { kernel: 'lanczos3' }).raw().toBuffer(),
]);

const ON = ow * oh;
const out = Buffer.alloc(ON * 4);
for (let i = 0; i < ON; i++) {
  const a = clamp(smallAlpha[i], 0, 255);
  out[i * 4 + 3] = a;
  const k = a / 255;
  out[i * 4] = clamp(Math.round(smallPremultiplied[i * 3] / k), 0, 255);
  out[i * 4 + 1] = clamp(Math.round(smallPremultiplied[i * 3 + 1] / k), 0, 255);
  out[i * 4 + 2] = clamp(Math.round(smallPremultiplied[i * 3 + 2] / k), 0, 255);
}

const shadowOut = Buffer.alloc(ON * 4);
for (let i = 0; i < ON; i++) {
  shadowOut[i * 4] = SHADOW_RGB[0];
  shadowOut[i * 4 + 1] = SHADOW_RGB[1];
  shadowOut[i * 4 + 2] = SHADOW_RGB[2];
  shadowOut[i * 4 + 3] = clamp(smallShadow[i], 0, 255);
}

/* ---------- PNG: палитра 256 цветов с альфой; вес — не больше MAX_BYTES ---------- */
const puppyImage = sharp(out, { raw: { width: ow, height: oh, channels: 4 } });
const variants = [
  { quality: 100, dither: 1 },
  { quality: 92, dither: 0.85 },
  { quality: 84, dither: 0.7 },
];
let puppyPng;
let chosen;
for (const variant of variants) {
  const buffer = await puppyImage.clone().png({ palette: true, ...variant, effort: 10 }).toBuffer();
  chosen = { ...variant, bytes: buffer.length };
  puppyPng = buffer;
  if (buffer.length <= MAX_BYTES) break;
}
if (puppyPng.length > MAX_BYTES) {
  console.error(`PNG весит ${Math.round(puppyPng.length / 1024)} КБ — больше лимита ${MAX_BYTES / 1024} КБ. Уменьшите OUT_WIDTH или детализацию.`);
  process.exit(1);
}
const shadowPng = await sharp(shadowOut, { raw: { width: ow, height: oh, channels: 4 } })
  .png({ palette: true, quality: 70, dither: 0.4, effort: 10 })
  .toBuffer();

/* ---------- Контур для клика: силуэт по строкам, упрощённый до полигона ---------- */
/** Упрощение Дугласа — Пекера для незамкнутой ломаной. */
function simplifyOpen(points, epsilon) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let far = 0;
    let index = -1;
    const [ax, ay] = points[first];
    const [bx, by] = points[last];
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy) || 1;
    for (let i = first + 1; i < last; i++) {
      const d = Math.abs(dy * points[i][0] - dx * points[i][1] + bx * ay - by * ax) / length;
      if (d > far) {
        far = d;
        index = i;
      }
    }
    if (far > epsilon && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

/** Замкнутый контур: делится в двух самых удалённых точках, каждая половина упрощается отдельно. */
function simplify(points, epsilon) {
  if (points.length < 4) return points;
  let far = 0;
  let split = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[0][0], points[i][1] - points[0][1]);
    if (d > far) {
      far = d;
      split = i;
    }
  }
  if (!split) return points;
  const first = simplifyOpen(points.slice(0, split + 1), epsilon);
  const second = simplifyOpen(points.slice(split), epsilon);
  return [...first, ...second.slice(1, -1)];
}

const rightSide = [];
const leftSide = [];
for (let y = 0; y < oh; y += 2) {
  let minX = -1;
  let maxX = -1;
  for (let x = 0; x < ow; x++) {
    if (out[(y * ow + x) * 4 + 3] < 128) continue;
    if (minX < 0) minX = x;
    maxX = x;
  }
  if (minX < 0) continue;
  rightSide.push([maxX, y]);
  leftSide.push([minX, y]);
}
const contour = simplify([...rightSide, ...leftSide.reverse()], 1.1);
const hit = `polygon(${contour
  .map(([x, y]) => `${(((x + 0.5) / ow) * 100).toFixed(1)}% ${(((y + 0.5) / oh) * 100).toFixed(1)}%`)
  .join(', ')})`;

/* ---------- Метаданные для разметки и скрипта ---------- */
const body = {
  left: +((left - x0) / cw).toFixed(4),
  top: +((top - y0) / ch).toFixed(4),
  width: +((right - left + 1) / cw).toFixed(4),
  height: +((bottom - top + 1) / ch).toFixed(4),
};
const meta = `/**
 * Сгенерировано scripts/prepare-puppy.mjs (npm run assets:puppy) из фото щенка в корне проекта.
 * Не редактировать вручную: размеры, контур и точка рта пересчитываются из public/puppy.png.
 */
export const puppyAsset = {
  image: '/puppy.png',
  shadow: '/puppy-shadow.png',
  /** Размер холста в px: общая рамка для щенка и его тени. */
  width: ${ow},
  height: ${oh},
  /** Щенок внутри холста — доли ширины и высоты холста. Видимая высота щенка задаётся стилями через эти доли. */
  body: { left: ${body.left}, top: ${body.top}, width: ${body.width}, height: ${body.height} },
  /** Рот — куда щенок «берёт» мячик; доли ширины и высоты холста. */
  mouth: { x: ${((MOUTH.x - x0) / cw).toFixed(4)}, y: ${((MOUTH.y - y0) / ch).toFixed(4)} },
  /** Кликом отвечают только пиксели силуэта: контур в clip-path (проценты рамки холста). */
  hit: '${hit}',
} as const;
`;

mkdirSync(join(root, 'public'), { recursive: true });
writeFileSync(join(root, 'public', 'puppy.png'), puppyPng);
writeFileSync(join(root, 'public', 'puppy-shadow.png'), shadowPng);
writeFileSync(join(root, 'src', 'lib', 'puppy.ts'), meta);
console.log(
  `✔ public/puppy.png — ${ow}×${oh}, ${(puppyPng.length / 1024).toFixed(1)} КБ (палитра: quality ${chosen.quality}, dither ${chosen.dither}); ` +
    `щенок на холсте ${(body.width * 100).toFixed(1)}% × ${(body.height * 100).toFixed(1)}%`,
);
console.log(`✔ public/puppy-shadow.png — ${(shadowPng.length / 1024).toFixed(1)} КБ`);
console.log(`✔ src/lib/puppy.ts — контур клика из ${contour.length} точек`);

if (previewDir) {
  mkdirSync(previewDir, { recursive: true });
  for (const [name, background] of [['dark', '#191d21'], ['light', '#e2ddd2']]) {
    const zoom = 4;
    const layer = await sharp(puppyPng).ensureAlpha().resize(ow * zoom, oh * zoom, { kernel: 'nearest' }).png().toBuffer();
    const shadowLayer = await sharp(shadowPng).ensureAlpha().resize(ow * zoom, oh * zoom, { kernel: 'nearest' }).png().toBuffer();
    await sharp({ create: { width: ow * zoom, height: oh * zoom, channels: 4, background } })
      .composite([{ input: shadowLayer }, { input: layer }])
      .png()
      .toFile(join(previewDir, `puppy-${name}.png`));
    // В реальном масштабе: высота щенка 96 px, как на десктопе
    const realHeight = Math.round((96 / body.height) * 1);
    const real = await sharp(puppyPng).ensureAlpha().resize({ height: realHeight, kernel: 'lanczos3' }).png().toBuffer();
    const realShadow = await sharp(shadowPng).ensureAlpha().resize({ height: realHeight, kernel: 'lanczos3' }).png().toBuffer();
    const realMeta = await sharp(real).metadata();
    await sharp({ create: { width: realMeta.width + 40, height: realHeight + 40, channels: 4, background } })
      .composite([{ input: realShadow, left: 20, top: 20 }, { input: real, left: 20, top: 20 }])
      .resize({ kernel: 'nearest', width: (realMeta.width + 40) * 3, height: (realHeight + 40) * 3 })
      .png()
      .toFile(join(previewDir, `puppy-real-${name}.png`));
  }
  console.log(`✔ Превью: ${previewDir}`);
}
