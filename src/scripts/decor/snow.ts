/**
 * Снегопад на двух холстах.
 *
 * Задний холст лежит позади содержимого: там дальний и средний планы — много мелких хлопьев
 * разного размера, скорости и прозрачности. Передний холст — несколько крупных размытых хлопьев
 * «перед глазами» и снег, который осыпается с шапок (burst). Оба холста не ловят события указателя.
 *
 * Глубина хлопьев — z от 0 (далеко) до 1 (близко): от неё зависят размер, скорость, размах
 * покачивания и параллакс при прокрутке (дальние идут вместе со страницей, ближние почти стоят).
 * Анимация идёт в одном requestAnimationFrame и останавливается, когда снег выключен
 * или вкладка скрыта.
 */

interface Flake {
  x: number;
  y: number;
  z: number;
  /** Радиус ядра в CSS-пикселях. */
  r: number;
  vy: number;
  phase: number;
  speed: number;
  sway: number;
  drift: number;
  alpha: number;
  /** Текущая прозрачность с учётом плавного растворения (например, над портретом). */
  fade: number;
}

interface Burst {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const random = (min: number, max: number): number => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Хлопья рисуются готовыми спрайтами: радиальный градиент считается один раз, а не на каждом кадре. */
function makeSprite(size: number, stops: Array<[number, number]>): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const c = size / 2;
  const gradient = ctx.createRadialGradient(c, c, 0, c, c, c);
  for (const [offset, alpha] of stops) gradient.addColorStop(offset, `rgba(255,255,255,${alpha})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export class Snowfall {
  private readonly back: HTMLCanvasElement;
  private readonly front: HTMLCanvasElement;
  private readonly backCtx: CanvasRenderingContext2D | null;
  private readonly frontCtx: CanvasRenderingContext2D | null;
  private readonly crisp: HTMLCanvasElement;
  private readonly soft: HTMLCanvasElement;
  private readonly flakes: Flake[] = [];
  private readonly near: Flake[] = [];
  private readonly bursts: Burst[] = [];

  private width = 0;
  private height = 0;
  private frame = 0;
  private last = 0;
  private lastScroll = 0;
  /** Позиция курсора по горизонтали, 0…1; сглаживается для мягкого параллакса. */
  private pointer = 0.5;
  private pointerTarget = 0.5;
  /** Область, над которой ближние хлопья растворяются: портрет в первом экране. */
  private avoid: Rect | null = null;
  private avoidElement: HTMLElement | null = null;
  private running = false;
  private lite = false;

  constructor(root: ParentNode) {
    this.back = root.querySelector<HTMLCanvasElement>('[data-snow="back"]') ?? document.createElement('canvas');
    this.front = root.querySelector<HTMLCanvasElement>('[data-snow="front"]') ?? document.createElement('canvas');
    this.backCtx = this.back.getContext('2d');
    this.frontCtx = this.front.getContext('2d');
    this.crisp = makeSprite(32, [
      [0, 1],
      [0.45, 0.95],
      [0.75, 0.35],
      [1, 0],
    ]);
    this.soft = makeSprite(64, [
      [0, 0.85],
      [0.3, 0.55],
      [0.65, 0.18],
      [1, 0],
    ]);
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    this.lite = connection?.saveData === true;
  }

  /** Элемент, над которым ближние хлопья не летят (лицо на портрете остаётся открытым). */
  avoidOver(element: HTMLElement | null): void {
    this.avoidElement = element;
    this.measureAvoid();
  }

  start(): void {
    if (this.running || !this.backCtx || !this.frontCtx) return;
    this.running = true;
    this.resize();
    this.lastScroll = window.scrollY;
    this.last = 0;
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  stop(): void {
    this.running = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.flakes.length = 0;
    this.near.length = 0;
    this.bursts.length = 0;
    this.backCtx?.clearRect(0, 0, this.width, this.height);
    this.frontCtx?.clearRect(0, 0, this.width, this.height);
  }

  /** Пересчитать размеры холстов (при смене окна или ориентации). */
  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.lite ? 1.25 : 2);
    for (const [canvas, ctx] of [
      [this.back, this.backCtx],
      [this.front, this.frontCtx],
    ] as const) {
      if (!ctx) continue;
      canvas.width = Math.round(this.width * dpr);
      canvas.height = Math.round(this.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const mobile = this.width < 700;
    const density = this.lite ? 0.5 : 1;
    const count = Math.round((mobile ? 60 : clamp(this.width / 9, 90, 190)) * density);
    while (this.flakes.length < count) this.flakes.push(this.spawnFlake(true));
    this.flakes.length = Math.min(this.flakes.length, count);
    const nearCount = Math.round((mobile ? 4 : 7) * density);
    while (this.near.length < nearCount) this.near.push(this.spawnNear(true));
    this.near.length = Math.min(this.near.length, nearCount);
    this.measureAvoid();
  }

  /** Хлопья падают с кромки элемента: от x1 до x2 по горизонтали на высоте y (координаты окна). */
  burst(x1: number, x2: number, y: number, count: number): void {
    if (!this.running) return;
    for (let i = 0; i < count; i++) {
      const life = random(0.45, 0.9);
      this.bursts.push({
        x: random(x1, x2),
        y: y + random(-2, 2),
        vx: random(-34, 34),
        vy: random(10, 60),
        life,
        maxLife: life,
        size: random(1.6, 3.6),
      });
    }
    if (this.bursts.length > 160) this.bursts.splice(0, this.bursts.length - 160);
  }

  /** Позиция курсора для параллакса: 0…1 по ширине окна. */
  setPointer(normalizedX: number): void {
    this.pointerTarget = clamp(normalizedX, 0, 1);
  }

  private measureAvoid(): void {
    const element = this.avoidElement;
    if (!element || !element.isConnected) {
      this.avoid = null;
      return;
    }
    const box = element.getBoundingClientRect();
    this.avoid = { left: box.left, top: box.top + window.scrollY, width: box.width, height: box.height };
  }

  private spawnFlake(anywhere: boolean): Flake {
    const z = random(0.15, 0.8);
    return {
      x: random(-20, this.width + 20),
      y: anywhere ? random(-20, this.height) : random(-80, -20),
      z,
      r: 0.7 + z * 2.3,
      vy: 14 + z * 52,
      phase: random(0, Math.PI * 2),
      speed: random(0.5, 1.3),
      sway: 4 + z * 17,
      drift: random(-5, 5),
      alpha: 0.35 + z * 0.65,
      fade: 1,
    };
  }

  private spawnNear(anywhere: boolean): Flake {
    return {
      x: random(-30, this.width + 30),
      y: anywhere ? random(-20, this.height) : random(-120, -30),
      z: 1,
      r: random(2.6, 5.2),
      vy: random(70, 130),
      phase: random(0, Math.PI * 2),
      speed: random(0.5, 0.9),
      sway: random(18, 36),
      drift: random(-14, 14),
      alpha: random(0.3, 0.6),
      fade: 1,
    };
  }

  private tick(now: number): void {
    this.frame = 0;
    if (!this.running) return;
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016);
    this.last = now;
    const t = now / 1000;
    const width = this.width;
    const height = this.height;
    const scroll = window.scrollY;
    const scrollDelta = scroll - this.lastScroll;
    this.lastScroll = scroll;
    this.pointer += (this.pointerTarget - this.pointer) * Math.min(1, dt * 2.5);
    const wind = Math.sin(t * 0.23) * 10 + Math.sin(t * 0.57) * 4;

    // ---------- Задний план ----------
    const back = this.backCtx;
    if (back) {
      back.clearRect(0, 0, width, height);
      for (const f of this.flakes) {
        this.move(f, dt, wind, scrollDelta, 0.95 - f.z * 0.8, width, height, () => this.spawnFlake(false));
        const parallax = (this.pointer - 0.5) * (f.z - 0.45) * 26;
        const size = f.r * 4;
        back.globalAlpha = f.alpha * f.fade;
        back.drawImage(this.crisp, f.x + parallax - size / 2, f.y - size / 2, size, size);
      }
      back.globalAlpha = 1;
    }

    // ---------- Ближний план: хлопья перед глазами и осыпавшийся снег ----------
    const front = this.frontCtx;
    if (front) {
      front.clearRect(0, 0, width, height);
      for (const f of this.near) {
        this.move(f, dt, wind, scrollDelta, 0.15, width, height, () => this.spawnNear(false));
        // Над портретом ближние хлопья растворяются: лицо остаётся открытым
        const rect = this.avoid;
        const over =
          rect !== null && f.x > rect.left && f.x < rect.left + rect.width && f.y > rect.top - scroll && f.y < rect.top - scroll + rect.height;
        f.fade += ((over ? 0 : 1) - f.fade) * Math.min(1, dt * 4);
        if (f.fade < 0.02) continue;
        const parallax = (this.pointer - 0.5) * (f.z - 0.45) * 60;
        const size = f.r * 6;
        front.globalAlpha = f.alpha * f.fade;
        front.drawImage(this.soft, f.x + parallax - size / 2, f.y - size / 2, size, size);
      }
      for (let i = this.bursts.length - 1; i >= 0; i--) {
        const b = this.bursts[i];
        if (!b) continue;
        b.life -= dt;
        if (b.life <= 0) {
          this.bursts.splice(i, 1);
          continue;
        }
        b.vy += 420 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        const size = b.size * 4;
        front.globalAlpha = Math.min(1, (b.life / b.maxLife) * 1.6);
        front.drawImage(this.crisp, b.x - size / 2, b.y - size / 2, size, size);
      }
      front.globalAlpha = 1;
    }

    this.frame = requestAnimationFrame((next) => this.tick(next));
  }

  /** Движение хлопьев: падение, ветер, покачивание и параллакс от прокрутки. Выпавший хлопья
   *  заменяется новым (respawn) того же плана. */
  private move(
    f: Flake,
    dt: number,
    wind: number,
    scrollDelta: number,
    parallax: number,
    width: number,
    height: number,
    respawn: () => Flake,
  ): void {
    f.phase += f.speed * dt;
    f.y += f.vy * dt - scrollDelta * parallax;
    f.x += (wind * (0.3 + f.z) + Math.cos(f.phase) * f.sway * f.z + f.drift) * dt;
    if (f.y > height + 24) {
      Object.assign(f, respawn(), { x: random(-20, width + 20) });
    } else if (f.y < -140) {
      f.y = height + 12;
    }
    if (f.x < -40) f.x = width + 36;
    else if (f.x > width + 40) f.x = -36;
  }
}
