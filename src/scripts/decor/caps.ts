/**
 * Снежные шапки на верхней кромке кнопок и карточек.
 *
 * Хозяевам (элементам по селектору HOSTS) скрипт ставит атрибут data-cap — по нему стили
 * (src/styles/decor.css) рисуют псевдоэлемент ШАПКИ ЦЕЛИКОМ ВЫШЕ верхней границы элемента.
 * Поэтому снег никогда не заходит на кнопку и не перекрывает текст: он лежит на внешней кромке.
 *
 * Пока идёт снег, шапка растёт: --snow ползёт от 0 до 1 у каждого хозяина со своим темпом.
 * Карточка, только что появившаяся на экране, уже несёт часть снега — снег шёл и раньше.
 * Наведение курсора или нажатие сбрасывают шапку (она мягко съезжает), а с её кромки
 * на переднем холсте падают хлопья. Дальше шапка копится заново.
 */

const HOSTS = '.btn, .service, .project, .services__notes, .contacts__panel, .hero__media';
const SHAPES = ['a', 'b', 'c'] as const;
/** Время от пустой кромки до полной шапки, секунды. */
const GROW_MIN = 45;
const GROW_MAX = 110;
/** Сколько снега уже лежит на карточке, когда она впервые попадает в поле зрения. */
const START_MIN = 0.3;
const START_MAX = 0.75;
/** Обновление --snow реже кадров: рост на доли пикселя незаметен, а пересчёт стилей дорог. */
const TICK_MS = 280;

interface Host {
  element: HTMLElement;
  snow: number;
  rate: number;
  seen: boolean;
  shedding: boolean;
}

const random = (min: number, max: number): number => min + Math.random() * (max - min);

export class SnowCaps {
  private readonly hosts: Host[] = [];
  private readonly observer: IntersectionObserver | null;
  private readonly snow: { burst: (x1: number, x2: number, y: number, count: number) => void };
  private readonly finePointer: boolean;
  private timer = 0;
  private enabled = false;
  private motion = true;

  constructor(snow: SnowCaps['snow']) {
    this.snow = snow;
    this.finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    this.observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(this.onIntersect, { rootMargin: '80px' }) : null;
  }

  init(): void {
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(HOSTS))) {
      if (element.closest('dialog, .decor')) continue;
      const shape = SHAPES[this.hosts.length % SHAPES.length];
      element.dataset.cap = shape;
      const host: Host = { element, snow: 0, rate: 1 / random(GROW_MIN, GROW_MAX), seen: false, shedding: false };
      this.hosts.push(host);
      this.observer?.observe(element);

      // Наведение курсора: снег съезжает с кромки
      if (this.finePointer) {
        element.addEventListener('pointerenter', () => this.shed(host));
      }
      // Нажатие (мышь, касание, клавиатура): то же самое — в момент нажатия
      element.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse') this.shed(host);
      });
      element.addEventListener('click', () => this.shed(host));
    }
  }

  setEnabled(enabled: boolean, motion: boolean): void {
    this.enabled = enabled;
    this.motion = motion;
    if (enabled && motion) {
      if (!this.timer) this.timer = window.setInterval(() => this.tick(), TICK_MS);
    } else {
      if (this.timer) window.clearInterval(this.timer);
      this.timer = 0;
      // Без движения (или без зимы) шапки не растут; при fx-static их высоту задаёт CSS
      for (const host of this.hosts) {
        if (!enabled) {
          host.snow = 0;
          host.element.style.removeProperty('--snow');
        }
      }
    }
  }

  /** Сброс шапки: она мягко осыпается, а с кромки падают хлопья. */
  private shed(host: Host): void {
    if (!this.enabled || !this.motion || host.shedding || host.snow < 0.04) return;
    host.shedding = true;
    host.snow = 0;
    const { element } = host;
    element.classList.add('is-shedding');
    element.style.setProperty('--snow', '0');
    const box = element.getBoundingClientRect();
    if (box.bottom > 0 && box.top < window.innerHeight) {
      const inset = Math.min(box.width * 0.2, 14);
      const count = Math.round(Math.min(26, Math.max(6, box.width / 16)));
      this.snow.burst(box.left + inset, box.right - inset, box.top - 1, count);
    }
    // transitionend не придёт, если элемент скрылся; страховка снимает класс сама
    window.setTimeout(() => {
      element.classList.remove('is-shedding');
      host.shedding = false;
    }, 480);
    element.addEventListener('transitionend', () => element.classList.remove('is-shedding'), { once: true });
  }

  private readonly onIntersect = (entries: IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const host = this.hosts.find((item) => item.element === entry.target);
      if (!host) continue;
      if (entry.isIntersecting && !host.seen) {
        host.seen = true;
        if (this.enabled && this.motion) {
          host.snow = random(START_MIN, START_MAX);
          host.element.style.setProperty('--snow', host.snow.toFixed(3));
        }
      }
    }
  };

  private tick(): void {
    if (document.hidden) return;
    for (const host of this.hosts) {
      if (!host.seen || host.shedding || host.snow >= 1) continue;
      host.snow = Math.min(1, host.snow + host.rate * (TICK_MS / 1000));
      host.element.style.setProperty('--snow', host.snow.toFixed(3));
    }
  }
}
