/**
 * Щенок — персонаж внизу экрана (растровый: public/puppy.png и его тень, npm run assets:puppy).
 *
 * Конечный автомат с тремя состояниями:
 *   IDLE     — сидит справа внизу и дышит (масштаб по вертикали 1 → 1.028, по горизонтали 1 → 0.988,
 *              период 2.6 с). Каждые 5–8 с слегка наклоняет голову (3–5°) или мягко подпрыгивает (3–4 px).
 *   EXCITED  — по нажатию на щенка: два быстрых упругих подскока со сплющиванием на 4% при приземлении,
 *              наклон головы −8° → +7° → 0, три секунды дыхания вдвое чаще и 2–3 изумрудно-золотистые
 *              искорки. Повторное нажатие добавляет импульсы к текущему движению — без сбоя координат.
 *   FETCH    — кнопка мячика: мячик летит по параболе влево (на 55–75% ширины окна) с тремя затухающими
 *              отскоками; через 250 мс щенок разворачивается (scaleX(-1)) и бежит за ним галопом —
 *              серия пружинистых прыжков и наклон корпуса на 9°; берёт мячик, разворачивается, приносит
 *              к кнопке, кладёт его и радостно подпрыгивает — снова IDLE.
 *
 * Все движения — суммы импульсов (профилей sin), которые начинаются и заканчиваются в нуле, поэтому
 * наложение и перезапуск никогда не дёргают картинку. Прыжок, тень на земле и дыхание — независимые
 * слои (src/styles/decor.css); кадр — один requestAnimationFrame, меняются только transform.
 */
import { puppyAsset } from '../../lib/puppy.ts';

type Phase = 'idle' | 'excited' | 'fetch';
type FetchStep = 'wait' | 'chase' | 'pickup' | 'turn' | 'return' | 'drop' | 'celebrate';
type BallState = 'home' | 'flying' | 'resting' | 'carried' | 'returning';

/** Импульс движения: значение amp·sin(π·u), где u за duration секунд идёт от 0 до 1. */
interface Pulse {
  start: number;
  duration: number;
  amp: number;
}

interface Point {
  x: number;
  y: number;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Участок полёта мячика: по горизонтали ровно, по вертикали — парабола высотой height. */
interface Segment {
  from: Point;
  to: Point;
  duration: number;
  height: number;
  /** Полный оборот за участок, градусы. */
  spin: number;
}

interface Flight {
  segments: Segment[];
  index: number;
  t: number;
  rotation: number;
  onDone: () => void;
}

/** Бег по горизонтали: смещение от дома меняется от from до to за duration секунд. */
interface Run {
  from: number;
  to: number;
  duration: number;
}

interface Parts {
  stage: HTMLElement;
  el: HTMLElement;
  turn: HTMLElement;
  hop: HTMLElement;
  shadow: HTMLElement;
  hit: HTMLButtonElement;
  sparks: HTMLElement;
  ballButton: HTMLButtonElement;
  ballFly: HTMLElement;
  ballShadow: HTMLElement;
}

const random = (min: number, max: number): number => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
/** Плавный разгон и торможение: s-образная кривая от 0 до 1. */
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

/* ---------- Параметры (секунды, пиксели, градусы) ---------- */
const BREATH_PERIOD = 2.6;
const BREATH_Y = 0.028;
const BREATH_X = 0.012;
/** Реплика в покое — раз в 5–8 секунд. */
const GESTURE_MIN = 5;
const GESTURE_MAX = 8;
/** Щенок побежит за мячиком через столько после броска. */
const CHASE_DELAY = 0.25;
/** Мячик и его отскоки: [длина по горизонтали, длительность]. */
const BALL_SIZE = 16;
const EDGE = 16;
const BOUNCES: ReadonlyArray<readonly [number, number]> = [
  [36, 0.32],
  [18, 0.22],
  [7, 0.14],
];
/** Галоп: период прыжка, высота прыжка (доля высоты щенка) и наклон корпуса на бегу. */
const GALLOP_PERIOD = 0.27;
const GALLOP_HEIGHT = 0.07;
const LEAN_RUN = 9;
/** Скорость бега — долей высоты щенка в секунду. */
const RUN_SPEED = 9;
/** Радостное дыхание после игры — двое быстрее обычного столько секунд. */
const EXCITED_BREATH = 3;

const SPARK_HEART =
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-8-5.4-8-11.3A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 3.1C20 15.6 12 21 12 21z"/></svg>';
const SPARK_STAR =
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>';

/** Сумма активных импульсов; закончившиеся выбрасываются. */
function sumPulses(pulses: Pulse[], now: number): number {
  let value = 0;
  for (let i = pulses.length - 1; i >= 0; i--) {
    const pulse = pulses[i];
    if (!pulse) continue;
    const u = (now - pulse.start) / pulse.duration;
    if (u >= 1) {
      pulses.splice(i, 1);
    } else if (u > 0) {
      value += pulse.amp * Math.sin(Math.PI * u);
    }
  }
  return value;
}

function findParts(root: ParentNode): Parts | null {
  const q = <T extends Element>(selector: string): T | null => root.querySelector<T>(selector);
  const stage = q<HTMLElement>('[data-puppy-stage]');
  const el = q<HTMLElement>('[data-puppy]');
  const turn = q<HTMLElement>('.puppy__turn');
  const hop = q<HTMLElement>('.puppy__hop');
  const shadow = q<HTMLElement>('.puppy__shadow');
  const hit = q<HTMLButtonElement>('[data-puppy-hit]');
  const sparks = q<HTMLElement>('[data-puppy-sparks]');
  const ballButton = q<HTMLButtonElement>('[data-ball]');
  const ballFly = q<HTMLElement>('[data-ball-fly]');
  const ballShadow = q<HTMLElement>('[data-ball-shadow]');
  if (!stage || !el || !turn || !hop || !shadow || !hit || !sparks || !ballButton || !ballFly || !ballShadow) return null;
  return { stage, el, turn, hop, shadow, hit, sparks, ballButton, ballFly, ballShadow };
}

export class Puppy {
  private readonly parts: Parts | null;
  private enabled = false;
  private phase: Phase = 'idle';
  private step: FetchStep = 'wait';
  private stepTime = 0;
  /** Время с включения щенка, секунды: по нему отсчитываются импульсы и реплики. */
  private time = 0;
  private nextGesture = 0;
  private excitedUntil = 0;
  private breathPhase = 0;
  private breathRate = 1;

  private hopPulses: Pulse[] = [];
  private tiltPulses: Pulse[] = [];
  private squashPulses: Pulse[] = [];

  /** Бег по горизонтали: смещение от дома, разворот и наклон корпуса. */
  private x = 0;
  private face = 1;
  private faceTarget = 1;
  private lean = 0;
  private gallop = 0;
  private gallopAmp = 0;
  private run: Run | null = null;
  /** Картинка щенка в покое (без transform): от неё считаются лапы, рот и точка броска. */
  private home: Rect = { left: 0, top: 0, width: 0, height: 0 };
  private remeasure = false;

  private ballState: BallState = 'home';
  private flight: Flight | null = null;
  private ball: Point = { x: 0, y: 0 };
  /** Мячик поднимается с земли в пасть: 0 — на земле, 1 — в пасти. */
  private carry = 0;
  private restX = 0;
  private restTime = 0;
  /** Высота подскока над землёй в текущем кадре (отрицательно — вверх): считается один раз за кадр. */
  private hop = 0;

  private frame = 0;
  private last = 0;
  private lastState = '';

  constructor(root: ParentNode) {
    this.parts = findParts(root);
    if (!this.parts) return;
    this.parts.hit.addEventListener('click', () => this.excite());
    this.parts.ballButton.addEventListener('click', () => this.throwBall());
    window.addEventListener('resize', () => this.onResize(), { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.stopLoop();
      else this.startLoop();
    });
  }

  /** Показать или убрать щенка (переключатель в меню «Оформление»). */
  setEnabled(enabled: boolean): void {
    if (!this.parts || enabled === this.enabled) return;
    this.enabled = enabled;
    this.reset();
    if (enabled) {
      this.measure();
      this.scheduleGesture();
      this.startLoop();
    }
  }

  // ---------------------------------------------------------------- нажатия

  /** EXCITED: два подскока, наклон головы, искорки и учащённое дыхание. */
  private excite(): void {
    if (!this.enabled || this.phase === 'fetch') return;
    const hop = this.hopPulses;
    const squash = this.squashPulses;
    const tilt = this.tiltPulses;
    this.add(hop, 0, 0.3, -11);
    this.add(hop, 0.28, 0.24, -7);
    this.add(squash, 0.3, 0.16, -0.04);
    this.add(squash, 0.52, 0.14, -0.03);
    this.add(tilt, 0, 0.2, -8);
    this.add(tilt, 0.2, 0.26, 7);
    this.excitedUntil = this.time + EXCITED_BREATH;
    this.phase = 'excited';
    this.burst(2 + (Math.random() < 0.5 ? 1 : 0));
  }

  /** FETCH: бросок мячика влево — щенок сбегает за ним и приносит обратно. */
  private throwBall(): void {
    const parts = this.parts;
    if (!parts || !this.enabled || this.phase === 'fetch') return;
    this.measure();
    const button = parts.ballButton.getBoundingClientRect();
    const from: Point = { x: button.left + button.width / 2, y: button.top + button.height / 2 };
    const ground = this.pawLine() - BALL_SIZE / 2;
    const bounce = BOUNCES.reduce((sum, [length]) => sum + length, 0);
    // Летит на 55–75% ширины окна, но после отскоков остаётся не ближе безопасного отступа от левого края —
    // с запасом в половину щенка: он подбегает к мячику центром и тоже должен остаться в экране
    const half = this.home.width / 2;
    const landX = Math.max(from.x - random(0.55, 0.75) * window.innerWidth, EDGE + half + bounce);
    const height = clamp(window.innerHeight * 0.42, 180, 420);
    const distance = from.x - landX;
    const segments: Segment[] = [{ from, to: { x: landX, y: ground }, duration: clamp(0.7 + distance / 1600, 0.85, 1.25), height, spin: 540 }];
    let x = landX;
    let ratio = 1;
    for (const [length, duration] of BOUNCES) {
      ratio *= 0.36;
      segments.push({ from: { x, y: ground }, to: { x: x - length, y: ground }, duration, height: height * ratio, spin: 120 * ratio });
      x -= length;
    }
    this.restX = x;
    this.restTime = segments.reduce((sum, segment) => sum + segment.duration, 0);
    this.flight = {
      segments,
      index: 0,
      t: 0,
      rotation: 0,
      onDone: () => {
        this.ballState = 'resting';
      },
    };
    this.ball = { ...from };
    this.ballState = 'flying';
    parts.ballButton.disabled = true;
    this.phase = 'fetch';
    this.setStep('wait');
  }

  // ---------------------------------------------------------------- шаги игры

  private setStep(step: FetchStep): void {
    this.step = step;
    this.stepTime = 0;
  }

  /** Разворот в сторону мячика и бег к точке, где он остановится. */
  private startChase(): void {
    this.faceTarget = -1;
    const mouthHome = this.home.left + puppyAsset.mouth.x * this.home.width;
    const to = this.restX - mouthHome;
    // Прибежать нужно не раньше, чем мячик уляжется, — но и не медленнее прогулочного шага
    const duration = Math.max(this.restTime - CHASE_DELAY + 0.1, Math.abs(to) / (RUN_SPEED * this.puppyHeight()));
    this.run = { from: this.x, to, duration };
    this.setStep('chase');
  }

  /** «Хватательное» движение: наклон вперёд, мячик поднимается в пасть. */
  private startPickup(): void {
    this.run = null;
    this.ballState = 'carried';
    this.carry = 0;
    this.add(this.tiltPulses, 0.04, 0.32, 10);
    this.add(this.squashPulses, 0.04, 0.22, -0.05);
    this.setStep('pickup');
  }

  private startTurn(): void {
    this.faceTarget = 1;
    this.setStep('turn');
  }

  /** Обратно домой с мячиком. */
  private startReturn(): void {
    const duration = clamp(Math.abs(this.x) / (RUN_SPEED * this.puppyHeight()), 0.8, 1.8);
    this.run = { from: this.x, to: 0, duration };
    this.setStep('return');
  }

  /** Дома: мячик летит из пасти обратно на кнопку. */
  private startDrop(): void {
    const parts = this.parts;
    if (!parts) return;
    this.run = null;
    const button = parts.ballButton.getBoundingClientRect();
    this.flight = {
      segments: [
        {
          from: this.mouthPoint(0),
          to: { x: button.left + button.width / 2, y: button.top + button.height / 2 },
          duration: 0.45,
          height: 70,
          spin: -120,
        },
      ],
      index: 0,
      t: 0,
      rotation: 0,
      onDone: () => this.finishCycle(),
    };
    this.ballState = 'returning';
    this.setStep('drop');
  }

  /** Мячик снова на кнопке; победный прыжок — и в покой. */
  private finishCycle(): void {
    const parts = this.parts;
    if (!parts) return;
    this.flight = null;
    this.ballState = 'home';
    this.add(this.hopPulses, 0.05, 0.42, -11);
    this.add(this.hopPulses, 0.36, 0.28, -6);
    this.add(this.squashPulses, 0.47, 0.18, -0.05);
    this.add(this.tiltPulses, 0.05, 0.22, -7);
    this.add(this.tiltPulses, 0.27, 0.26, 6);
    this.excitedUntil = this.time + 2;
    this.burst(3);
    this.setStep('celebrate');
  }

  /** Цикл игры закончен: щенок успокоился, кнопка мячика снова работает. */
  private finishCelebrate(): void {
    const parts = this.parts;
    if (!parts) return;
    parts.ballButton.disabled = false;
    this.phase = 'idle';
    this.scheduleGesture();
  }

  /** Реплика в покое: наклон головы или мягкий подскок. */
  private gesture(): void {
    if (Math.random() < 0.5) {
      this.add(this.tiltPulses, 0, 1.3, random(3, 5) * (Math.random() < 0.5 ? -1 : 1));
    } else {
      this.add(this.hopPulses, 0, 0.36, -3.5);
      this.add(this.squashPulses, 0.36, 0.16, -0.03);
    }
  }

  private scheduleGesture(): void {
    this.nextGesture = this.time + random(GESTURE_MIN, GESTURE_MAX);
  }

  private add(pulses: Pulse[], delay: number, duration: number, amp: number): void {
    pulses.push({ start: this.time + delay, duration, amp });
  }

  /** Искорки: изумрудные сердечки и золотистые звёздочки, тающие вверх. */
  private burst(count: number): void {
    const sparks = this.parts?.sparks;
    if (!sparks) return;
    // Частые нажатия не копят искорки бесконечно
    count = Math.min(count, Math.max(0, 12 - sparks.childElementCount));
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('span');
      const gold = i % 2 === 1;
      spark.className = gold ? 'spark spark--gold' : 'spark';
      spark.style.setProperty('--dx', `${random(-30, 30).toFixed(0)}px`);
      spark.style.setProperty('--delay', `${(i * 0.09).toFixed(2)}s`);
      spark.style.setProperty('--rot', `${random(-40, 40).toFixed(0)}deg`);
      spark.innerHTML = gold ? SPARK_STAR : SPARK_HEART;
      spark.addEventListener('animationend', () => spark.remove(), { once: true });
      sparks.append(spark);
    }
  }

  // ---------------------------------------------------------------- геометрия

  /** Нижняя точка лап щенка (линия земли) в координатах окна. */
  private pawLine(): number {
    return this.home.top + this.home.height * (puppyAsset.body.top + puppyAsset.body.height);
  }

  /** Видимая высота щенка в пикселях. */
  private puppyHeight(): number {
    return this.home.height * puppyAsset.body.height;
  }

  /** Пасть на экране: туда «берётся» мячик. */
  private mouthPoint(hopY: number): Point {
    return {
      x: this.home.left + this.x + puppyAsset.mouth.x * this.home.width,
      y: this.home.top + hopY + puppyAsset.mouth.y * this.home.height,
    };
  }

  /** Положение щенка в покое. Во время игры картинка сдвинута — замер откладывается. */
  private measure(): void {
    const parts = this.parts;
    if (!parts) return;
    if (this.phase === 'fetch') {
      this.remeasure = true;
      return;
    }
    const box = parts.el.getBoundingClientRect();
    if (box.width <= 0) return;
    this.home = { left: box.left, top: box.top, width: box.width, height: box.height };
  }

  private onResize(): void {
    this.measure();
  }

  // ---------------------------------------------------------------- цикл

  private startLoop(): void {
    if (this.frame || !this.enabled || !this.parts) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Всё в исходное положение: щенок дома, мячик на кнопке. */
  private reset(): void {
    const parts = this.parts;
    if (!parts) return;
    this.stopLoop();
    this.phase = 'idle';
    this.setStep('wait');
    this.x = 0;
    this.face = 1;
    this.faceTarget = 1;
    this.lean = 0;
    this.gallop = 0;
    this.gallopAmp = 0;
    this.hop = 0;
    this.run = null;
    this.hopPulses = [];
    this.tiltPulses = [];
    this.squashPulses = [];
    this.flight = null;
    this.ballState = 'home';
    parts.ballButton.disabled = false;
    parts.sparks.replaceChildren();
    this.render();
    this.renderBall();
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (!this.enabled || document.hidden) return;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.update(dt);
    this.render();
    this.renderBall();
    this.frame = requestAnimationFrame(this.tick);
  };

  private update(dt: number): void {
    this.time += dt;
    if (this.remeasure && this.phase !== 'fetch') {
      this.remeasure = false;
      this.measure();
    }

    // Дыхание: вдвое чаще, пока щенок радуется
    this.breathRate += ((this.time < this.excitedUntil ? 2 : 1) - this.breathRate) * Math.min(1, dt * 4);
    this.breathPhase += (dt * 2 * Math.PI * this.breathRate) / BREATH_PERIOD;

    if (this.phase === 'idle') {
      if (this.time >= this.nextGesture) {
        this.gesture();
        this.scheduleGesture();
      }
    } else if (this.phase === 'excited') {
      if (this.time >= this.excitedUntil && !this.hopPulses.length && !this.tiltPulses.length) {
        this.phase = 'idle';
        this.scheduleGesture();
      }
    } else {
      this.updateFetch(dt);
    }

    // Разворот и наклон корпуса догоняют цель плавно
    this.face += (this.faceTarget - this.face) * Math.min(1, dt * 12);
    if (Math.abs(this.faceTarget - this.face) < 0.01) this.face = this.faceTarget;
    this.lean += ((this.run ? LEAN_RUN : 0) - this.lean) * Math.min(1, dt * 9);

    this.hop = this.computeHop();
    this.updateBall(dt);
  }

  private updateFetch(dt: number): void {
    this.stepTime += dt;
    switch (this.step) {
      case 'wait':
        if (this.stepTime >= CHASE_DELAY) this.startChase();
        break;
      case 'chase':
      case 'return': {
        const run = this.run;
        if (!run) break;
        const p = Math.min(1, this.stepTime / run.duration);
        this.x = lerp(run.from, run.to, smooth(p));
        // Галоп: прыжки встают на поток в начале бега и сходит на нет в конце
        this.gallopAmp = Math.min(smooth(p / 0.15), smooth((1 - p) / 0.15));
        this.gallop = (this.gallop + dt / GALLOP_PERIOD) % 1;
        if (p >= 1) {
          this.x = run.to;
          this.gallopAmp = 0;
          if (this.step === 'chase') this.startPickup();
          else this.startDrop();
        }
        break;
      }
      case 'pickup':
        if (this.stepTime >= 0.45) this.startTurn();
        break;
      case 'turn':
        if (this.stepTime >= 0.22) this.startReturn();
        break;
      case 'drop':
        // Ждём, пока мячик долетит до кнопки (finishCycle)
        break;
      case 'celebrate':
        if (this.stepTime >= 0.9) this.finishCelebrate();
        break;
    }
  }

  // ---------------------------------------------------------------- мячик

  private updateBall(dt: number): void {
    const flight = this.flight;
    if (flight) {
      const segment = flight.segments[flight.index];
      if (!segment) {
        this.endFlight();
        return;
      }
      flight.t += dt;
      const p = Math.min(1, flight.t / segment.duration);
      // Ровный горизонтальный полёт и парабола по высоте
      this.ball = {
        x: lerp(segment.from.x, segment.to.x, p),
        y: lerp(segment.from.y, segment.to.y, p) - segment.height * 4 * p * (1 - p),
      };
      flight.rotation += (dt / segment.duration) * segment.spin;
      if (p >= 1) {
        flight.index += 1;
        flight.t = 0;
        if (flight.index >= flight.segments.length) this.endFlight();
      }
    } else if (this.ballState === 'carried') {
      // Мячик плавно поднимается с земли и дальше держится в пасти
      this.carry = Math.min(1, this.carry + dt * 7);
      const held = this.mouthPoint(this.hop);
      this.ball = { x: lerp(this.ball.x, held.x, this.carry), y: lerp(this.ball.y, held.y, this.carry) };
    }
  }

  private endFlight(): void {
    const done = this.flight?.onDone;
    this.flight = null;
    done?.();
  }

  /** Высота подскока щенка над землёй (отрицательно — вверх): импульсы прыжков плюс галоп. */
  private computeHop(): number {
    const gallop = -GALLOP_HEIGHT * this.puppyHeight() * Math.sin(Math.PI * this.gallop) ** 2 * this.gallopAmp;
    return sumPulses(this.hopPulses, this.time) + gallop;
  }

  // ---------------------------------------------------------------- кадр

  private render(): void {
    const parts = this.parts;
    if (!parts) return;
    const hopY = this.hop;
    const tilt = sumPulses(this.tiltPulses, this.time) + this.lean;
    // Сплющивание при приземлении и на галопе, лёгкое растяжение в верхней точке прыжка
    const air = Math.sin(Math.PI * this.gallop) ** 2 * this.gallopAmp;
    const squash = sumPulses(this.squashPulses, this.time) - 0.05 * (1 - air) ** 2 * this.gallopAmp;
    const breath = 1 - Math.cos(this.breathPhase);
    const sx = (1 - squash * 1.2) * (1 - (BREATH_X / 2) * breath);
    const sy = (1 + squash + 0.02 * air) * (1 + (BREATH_Y / 2) * breath);

    parts.el.style.transform = `translate3d(${this.x.toFixed(1)}px, 0, 0)`;
    parts.turn.style.transform = `scaleX(${this.face.toFixed(3)})`;
    parts.hop.style.transform = `translate3d(0, ${hopY.toFixed(2)}px, 0) rotate(${tilt.toFixed(2)}deg) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

    // Тень на земле: чуть меньше и бледнее, пока щенок в воздухе
    const lift = clamp(-hopY / (0.12 * this.puppyHeight()), 0, 1);
    parts.shadow.style.transform = `scale(${(1 - 0.2 * lift).toFixed(3)})`;
    parts.shadow.style.opacity = (1 - 0.6 * lift).toFixed(3);

    const state = this.phase === 'fetch' ? `fetch:${this.step}` : this.phase;
    if (state !== this.lastState) {
      this.lastState = state;
      parts.stage.dataset.state = state;
    }
  }

  private renderBall(): void {
    const parts = this.parts;
    if (!parts) return;
    const visible = this.ballState !== 'home';
    parts.ballFly.hidden = !visible;
    if (!visible) {
      parts.ballShadow.hidden = true;
      return;
    }
    const rotation = this.flight ? this.flight.rotation : 0;
    parts.ballFly.style.transform = `translate3d(${this.ball.x.toFixed(1)}px, ${this.ball.y.toFixed(1)}px, 0) rotate(${rotation.toFixed(0)}deg)`;
    // Тень мячика лежит на земле, пока он летит; в пасти у щенка она не нужна
    const carried = this.ballState === 'carried';
    parts.ballShadow.hidden = carried;
    if (carried) return;
    const ground = this.pawLine();
    const height = clamp((ground - this.ball.y) / 240, 0, 1);
    parts.ballShadow.style.transform = `translate3d(${this.ball.x.toFixed(1)}px, ${(ground - 2).toFixed(1)}px, 0) scale(${(1 - 0.45 * height).toFixed(3)})`;
    parts.ballShadow.style.opacity = (0.9 * (1 - 0.7 * height)).toFixed(3);
  }
}
