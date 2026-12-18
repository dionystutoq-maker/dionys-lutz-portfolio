/**
 * Щенок — персонаж внизу страницы: автомат состояний над 3D-сценой (scene.ts) и ригом (model.ts).
 *
 *   IDLE       сидит и дышит (грудь, период 2.6 с), моргает раз в 2–5 с, кончик хвоста едва
 *              качается; раз в 6–11 с мелкая реплика — лёгкий наклон головы или взгляд в сторону.
 *   ATTENTIVE  на десктопе — наведение курсора, на телефоне — первое нажатие: уши поднимаются
 *              у основания и разворачиваются к зрителю, голова наклоняется набок и следит
 *              за курсором, хвост часто виляет, пасть приоткрыта, язык высунут — «собачье
 *              дыхание». Без звука.
 *   EXCITED    нажатие на щенка: приседание, прыжок с растяжением в воздухе, сплющиванием
 *              при приземлении и вторым подскоком; челюсть ходит дважды под «тяф-гав», уши
 *              взлетают и опадают, голова качается набок, хвост крутится, 2–3 искорки.
 *              Один звук на нажатие, и только если звук включён.
 *   FETCH      кнопка мячика: мячик вылетает из-под кнопки, летит перед мордой и скачет
 *              на земле; щенок следит за ним глазами и головой, тянется ближней лапой и
 *              накрывает его, радуется — мячик возвращается на кнопку. Без звука.
 *
 * Three.js не входит в основной скрипт: сцена и модель подгружаются dynamic import() только когда
 * щенок включён, и только когда браузер свободен. Контроллер общается со сценой простыми числами,
 * поэтому до загрузки ничего тяжёлого не нужно.
 *
 * Кликабельны только силуэт щенка (кнопка с clip-path по контуру модели) и кнопка мячика;
 * холст и контейнер пропускают события указателя.
 */
import { restPose, type Pose } from './pose.ts';
import { BARK_CUES, BarkVoice, createVoiceOutput, scheduleBark } from './voice.ts';
import type { Point3, PuppyStage } from './scene.ts';

type Phase = 'idle' | 'attentive' | 'excited' | 'fetch';
type FetchStep = 'throw' | 'bounce' | 'catch' | 'return';

interface Parts {
  widget: HTMLElement;
  canvas: HTMLCanvasElement;
  hit: HTMLButtonElement;
  sparks: HTMLElement;
  ballButton: HTMLButtonElement;
}

/** Реплика в покое: плавный уход и возврат (огибающая sin). */
interface Gesture {
  start: number;
  duration: number;
  yaw: number;
  pitch: number;
  roll: number;
}

interface BallState extends Point3 {
  scale: number;
  squash: number;
}

/** Диагностика для браузерного теста: попадает на window.__dlPuppy только при <html data-puppy-debug>. */
export interface PuppyDebug {
  stats(): Record<string, unknown>;
  pose(): Record<string, unknown>;
  /** Офлайн-рендер одного «тяф-гав» (0.9 с, 48 кГц, моно) — семплы для анализа. */
  renderBark(): Promise<number[]>;
  setView(view: { yaw?: number; pitch?: number; distance?: number; targetY?: number }): void;
  project(x: number, y: number, z: number): [number, number];
  catchPoint(side: 1 | -1): [number, number, number] | null;
  /** Останавливает цикл requestAnimationFrame (step ведёт анимацию сам). */
  pause(): void;
  resume(): void;
  /** Прокручивает анимацию на seconds вперёд шагами 1/60 с, без отрисовки — быстро и детерминированно. */
  step(seconds: number): void;
  /** Рисует один кадр текущей позы. */
  draw(): void;
}

declare global {
  interface Window {
    __dlPuppy?: PuppyDebug;
  }
}

/* ---------- Параметры (секунды, единицы сцены, радианы) ---------- */
const BREATH_PERIOD = 2.6;
const BLINK_MIN = 2.4;
const BLINK_MAX = 5.6;
const BLINK_TIME = 0.15;
/** Реплики покоя — раз в 6–11 секунд. */
const GESTURE_MIN = 6;
const GESTURE_MAX = 11;
/** Поворот головы в покое: щенок смотрит в камеру, которая стоит чуть левее центра. */
const HEAD_YAW = -0.06;
const HEAD_YAW_LIMIT = 0.75;
const HEAD_PITCH_MIN = -0.38;
const HEAD_PITCH_MAX = 0.35;
/** Взгляд: добавка к повороту головы в пределах глазного яблока. */
const EYE_YAW_LIMIT = 0.3;
const EYE_PITCH_LIMIT = 0.4;
/** Прыжок: два подскока и сплющивания при приземлениях. */
const HOP_A = { start: 0.07, duration: 0.36, height: 0.32 };
const HOP_B = { start: 0.52, duration: 0.26, height: 0.12 };
const LAND_A = { start: 0.43, duration: 0.09, depth: 0.1 };
const LAND_B = { start: 0.78, duration: 0.08, depth: 0.05 };
/** Движение челюсти — под слоги «тяф-гав»: раскладка та же, что у голоса (voice.ts), «гав» открывает пасть шире. */
const BARKS = BARK_CUES.map((cue, index) => ({ at: cue.at, duration: cue.duration, open: index === 0 ? 0.7 : 1 }));
const EXCITED_DURATION = 2.2;
/** На телефоне первое нажатие только привлекает внимание — на столько секунд. */
const TOUCH_ATTENTION = 3.5;
/** Игра с мячиком: бросок, два отскока, поимка, возврат на кнопку. */
const FETCH = { throwEnd: 0.62, bounce1End: 0.94, bounce2End: 1.16, pressAt: 1.3, returnAt: 1.95, end: 2.4 };
const FETCH_ARC = 1.1;
const BOUNCE_1 = 0.4;
const BOUNCE_2 = 0.14;
const RETURN_ARC = 0.5;
/** Хвост: в покое качается только кончик, с вниманием включаются все звенья. */
const TAIL_TIP = [0.04, 0.1, 0.25, 0.5, 0.8, 1];
const TAIL_FULL = [0.3, 0.42, 0.58, 0.75, 0.9, 1];
/** Не больше ~60 кадров в секунду: на экранах 120 Гц каждый второй кадр пропускается. */
const MIN_FRAME_MS = 1000 / 70;
/** Если кнопку мячика не удалось спроецировать на землю — мячик вылетает из этого угла. */
const BALL_HOME_FALLBACK: Point3 = { x: -1.2, y: 0.17, z: 0.4 };

const SPARK_HEART =
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-8-5.4-8-11.3A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 3.1C20 15.6 12 21 12 21z"/></svg>';
const SPARK_STAR =
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>';

const random = (min: number, max: number): number => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
/** Плавный разгон и торможение: s-образная кривая от 0 до 1. */
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
/** Экспоненциальное приближение к цели, не зависящее от частоты кадров; у цели — прилипает. */
const approach = (current: number, target: number, rate: number, dt: number): number => {
  const next = current + (target - current) * (1 - Math.exp(-rate * dt));
  return Math.abs(next - target) < 1e-4 ? target : next;
};
/** Импульс amp·sin(π·u) на отрезке [start, start + duration]; вне его 0 — начинается и кончается в нуле. */
const bump = (t: number, start: number, duration: number, amp: number): number => {
  const u = (t - start) / duration;
  return u > 0 && u < 1 ? amp * Math.sin(Math.PI * u) : 0;
};

function findParts(root: ParentNode): Parts | null {
  const widget = root.querySelector<HTMLElement>('[data-puppy3d]');
  if (!widget) return null;
  const canvas = widget.querySelector<HTMLCanvasElement>('[data-puppy3d-canvas]');
  const hit = widget.querySelector<HTMLButtonElement>('[data-puppy-hit]');
  const sparks = widget.querySelector<HTMLElement>('[data-puppy-sparks]');
  const ballButton = widget.querySelector<HTMLButtonElement>('[data-ball]');
  if (!canvas || !hit || !sparks || !ballButton) return null;
  return { widget, canvas, hit, sparks, ballButton };
}

export class Puppy {
  private readonly parts: Parts | null;
  /** Телефон или планшет без мыши: наведения нет, внимание даёт первое нажатие. */
  private readonly coarse: boolean = window.matchMedia('(hover: none), (pointer: coarse)').matches;
  private readonly voice = new BarkVoice();

  private stage: PuppyStage | null = null;
  private observer: ResizeObserver | null = null;
  private loading = false;
  private failed = false;
  private enabled = false;
  private sound = true;

  private phase: Phase = 'idle';
  private step: FetchStep = 'throw';
  /** Время с включения щенка, секунды: по нему отсчитываются все огибающие. */
  private time = 0;
  private frames = 0;
  private frame = 0;
  private last = 0;
  private lastRender = 0;

  /* Внимание */
  private hovered = false;
  private focused = false;
  /** На телефоне первое нажатие уже было — дальше щенок сразу радуется. */
  private noticed = false;
  private attentive = 0;
  private attentiveUntil = 0;
  private attentiveTilt = 0.2;
  private pointer = { yaw: 0, pitch: 0 };

  /* Дыхание, моргание, реплики */
  private breathPhase = 0;
  private nextBlink = 2;
  private blinkStart = -1;
  private blink = 0;
  private doubleBlink = false;
  private nextGesture = 7;
  private gesture: Gesture | null = null;

  /* Прыжок и игра */
  private exciteAt = -Infinity;
  private lift = 0;
  private squash = 0;
  private fetchAt = -Infinity;
  /** Сторона ловли: 1 — левая лапа щенка (правая на экране), −1 — правая. Чередуется. */
  private fetchSide: 1 | -1 = -1;
  private catchPoints: [Point3, Point3] | null = null;
  private ballHome: Point3 = BALL_HOME_FALLBACK;
  private ballPrev: Point3 | null = null;

  /* Сглаженные углы головы и фаза хвоста */
  private headYaw = HEAD_YAW;
  private headPitch = 0;
  private headRoll = 0;
  private wagPhase = 0;
  private readonly tail = [0, 0, 0, 0, 0, 0];
  private readonly pose: Pose = { ...restPose(), tail: this.tail, headYaw: HEAD_YAW };

  constructor(root: ParentNode) {
    this.parts = findParts(root);
    const parts = this.parts;
    if (!parts) return;
    parts.hit.addEventListener('click', () => this.onPuppyClick());
    parts.hit.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') this.setHovered(true);
    });
    parts.hit.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') this.setHovered(false);
    });
    parts.hit.addEventListener('pointermove', (event) => this.onPointerMove(event), { passive: true });
    // Клавиатура: Enter и Пробел дают click; видимый фокус равен наведению
    parts.hit.addEventListener('focus', () => {
      if (!parts.hit.matches(':focus-visible')) return;
      this.focused = true;
      this.setAttention();
    });
    parts.hit.addEventListener('blur', () => {
      this.focused = false;
    });
    parts.ballButton.addEventListener('click', () => this.throwBall());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.stopLoop();
      else this.startLoop();
    });
  }

  /* ---------------------------------------------------------------- настройки */

  /** Показать или убрать щенка (переключатель в меню «Оформление»). */
  setEnabled(enabled: boolean): void {
    if (!this.parts || enabled === this.enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.stopLoop();
      this.reset();
      return;
    }
    // Первый раз: подгрузить сцену (Three.js); рисовать начнём, когда она готова
    if (!this.stage) {
      // Мячик нельзя бросить, пока сцены нет
      if (this.parts) this.parts.ballButton.disabled = true;
      this.ensureStage();
      return;
    }
    this.startLoop();
  }

  /** Звук щенка (иконка динамика и переключатель в меню «Оформление»). */
  setSound(on: boolean): void {
    this.sound = on;
  }

  /** Освободить WebGL-контекст и слушатели — при выгрузке страницы. */
  dispose(): void {
    this.stopLoop();
    this.observer?.disconnect();
    this.voice.dispose();
    this.stage?.dispose();
    this.stage = null;
  }

  /* ---------------------------------------------------------------- загрузка сцены */

  private ensureStage(): void {
    if (this.loading || this.stage || this.failed) return;
    this.loading = true;
    const load = (): void => {
      this.mount()
        .catch(() => this.fail())
        .finally(() => {
          this.loading = false;
        });
    };
    // Не спорим с первым показом страницы: ждём простоя браузера, но не дольше секунды
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(load, { timeout: 1000 });
    else window.setTimeout(load, 300);
  }

  private async mount(): Promise<void> {
    const parts = this.parts;
    if (!parts) return;
    const [{ PuppyStage }, { buildPuppy }] = await Promise.all([import('./scene.ts'), import('./model.ts')]);
    const stage = new PuppyStage(parts.canvas, buildPuppy());
    this.stage = stage;

    stage.onContextLost = () => this.stopLoop();
    stage.onContextRestored = () => {
      stage.resize();
      this.updateSilhouette();
      this.startLoop();
    };
    this.observer = new ResizeObserver(() => this.onResize());
    this.observer.observe(parts.canvas);

    this.catchPoints = [stage.catchPoint(1), stage.catchPoint(-1)];
    this.updateSilhouette();
    parts.ballButton.disabled = false;
    this.publishState();
    parts.widget.dataset.ready = '';
    if (document.documentElement.hasAttribute('data-puppy-debug')) window.__dlPuppy = this.debugApi(stage);
    this.startLoop();
  }

  /** WebGL недоступен: виджет сворачивается, чтобы не оставлять пустое место. */
  private fail(): void {
    this.failed = true;
    const parts = this.parts;
    if (!parts) return;
    this.stopLoop();
    console.warn('Щенок: браузер не дал WebGL — виджет скрыт, остальной декор работает.');
    parts.widget.dataset.failed = '';
    parts.ballButton.disabled = true;
  }

  private onResize(): void {
    const stage = this.stage;
    if (!stage || !stage.resize()) return;
    this.updateSilhouette();
    // Контур построен по позе покоя — следующий кадр вернёт текущую позу
    if (this.enabled && !this.frame) stage.render(this.pose);
  }

  /** Контур силуэта в покое → clip-path кнопки: кликом отвечает только сам щенок. */
  private updateSilhouette(): void {
    const clip = this.stage?.silhouette();
    const hit = this.parts?.hit;
    if (!hit) return;
    // Без контура (холст пока без размера) кнопка скрыта: клики проходят насквозь
    hit.hidden = !clip;
    if (clip) hit.style.clipPath = clip;
  }

  /* ---------------------------------------------------------------- нажатия */

  private setHovered(on: boolean): void {
    this.hovered = on;
    if (on) this.setAttention();
  }

  /** Внимание: сторона наклона головы каждый раз новая. */
  private setAttention(): void {
    if (!this.stage) return;
    this.attentiveTilt = random(0.14, 0.24) * (Math.random() < 0.5 ? -1 : 1);
    if (this.phase === 'idle') this.setPhase('attentive');
  }

  private onPointerMove(event: PointerEvent): void {
    const rect = this.parts?.widget.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointer.yaw = x * 0.45;
    this.pointer.pitch = y * 0.3;
  }

  /** EXCITED: прыжок, «тяф-гав», уши и хвост. На телефоне первое нажатие — только внимание. */
  private onPuppyClick(): void {
    if (!this.stage || !this.enabled || this.phase === 'fetch') return;
    if (this.coarse && !this.noticed) {
      this.noticed = true;
      this.attentiveUntil = this.time + TOUCH_ATTENTION;
      this.setAttention();
      return;
    }
    this.noticed = true;
    this.exciteAt = this.time;
    this.attentiveUntil = this.time + EXCITED_DURATION;
    this.setPhase('excited');
    // Единственное место, где возникает звук: явное нажатие по щенку — один лай на нажатие
    if (this.sound) this.voice.bark(performance.now() / 1000);
    this.burst(2 + (Math.random() < 0.5 ? 1 : 0));
  }

  /** FETCH: мячик из-под кнопки — щенок его ловит. Звука нет: нажатие было не по щенку. */
  private throwBall(): void {
    const parts = this.parts;
    const stage = this.stage;
    if (!parts || !stage || !this.enabled || this.phase === 'fetch') return;
    const rect = parts.ballButton.getBoundingClientRect();
    this.ballHome = stage.groundPointAt(rect.left + rect.width / 2, rect.top + rect.height / 2) ?? BALL_HOME_FALLBACK;
    this.fetchSide = this.fetchSide === 1 ? -1 : 1;
    this.fetchAt = this.time;
    this.ballPrev = null;
    parts.ballButton.disabled = true;
    this.setPhase('fetch');
    this.setStep('throw');
  }

  private finishFetch(): void {
    const parts = this.parts;
    if (!parts) return;
    this.stage?.setBall(null);
    this.ballPrev = null;
    parts.ballButton.disabled = false;
    this.setPhase(this.hovered || this.focused ? 'attentive' : 'idle');
  }

  private setPhase(phase: Phase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.publishState();
  }

  private setStep(step: FetchStep): void {
    if (this.step === step) return;
    this.step = step;
    this.publishState();
  }

  private publishState(): void {
    if (this.parts) this.parts.widget.dataset.state = this.phase === 'fetch' ? `fetch:${this.step}` : this.phase;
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

  /* ---------------------------------------------------------------- цикл */

  private startLoop(): void {
    if (this.frame || !this.enabled || !this.stage || document.hidden) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Всё в исходное положение: щенок сидит, мячик спрятан. */
  private reset(): void {
    const parts = this.parts;
    if (!parts) return;
    this.phase = 'idle';
    this.publishState();
    this.hovered = false;
    this.attentive = 0;
    this.attentiveUntil = 0;
    this.gesture = null;
    this.lift = 0;
    this.squash = 0;
    this.headYaw = HEAD_YAW;
    this.headPitch = 0;
    this.headRoll = 0;
    this.ballPrev = null;
    this.stage?.setBall(null);
    parts.ballButton.disabled = false;
    parts.sparks.replaceChildren();
    if (this.stage) {
      Object.assign(this.pose, restPose(), { tail: this.tail, headYaw: HEAD_YAW });
      this.stage.render(this.pose);
    }
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const stage = this.stage;
    if (!this.enabled || document.hidden || !stage) return;
    if (this.lastRender && now - this.lastRender < MIN_FRAME_MS) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.05) : 1 / 60;
    this.last = now;
    this.lastRender = now;
    this.update(dt, stage);
    stage.render(this.pose);
    this.frames++;
    this.frame = requestAnimationFrame(this.tick);
  };

  /* ---------------------------------------------------------------- состояние */

  private update(dt: number, stage: PuppyStage): void {
    this.time += dt;
    const t = this.time;
    const excitedFor = t - this.exciteAt;

    /* Фазы */
    const attending = this.hovered || this.focused;
    if (this.phase === 'attentive' && !attending && t >= this.attentiveUntil) this.setPhase('idle');
    if (this.phase === 'excited' && excitedFor >= EXCITED_DURATION) this.setPhase(attending ? 'attentive' : 'idle');

    /* Внимание: вспыхивает быстро, гаснет медленно */
    const wantAttention = attending || t < this.attentiveUntil || this.phase === 'fetch';
    this.attentive = approach(this.attentive, wantAttention ? 1 : 0, wantAttention ? 11 : 4, dt);
    if (!wantAttention && this.attentive < 0.003) this.attentive = 0;

    this.breathPhase += (dt * 2 * Math.PI * (1 + 1.1 * this.attentive)) / BREATH_PERIOD;
    this.updateBlink(t);
    this.updateGesture(t);

    /* Прыжок: огибающие сглаживаются, поэтому повторное нажатие не дёргает картинку */
    let liftTarget = 0;
    let squashTarget = 0;
    let jaw = 0;
    let earFlop = 0;
    let joy = 0;
    let headSwing = 0;
    let lean = 0;
    if (this.phase === 'excited') {
      const e = excitedFor;
      liftTarget = bump(e, HOP_A.start, HOP_A.duration, HOP_A.height) + bump(e, HOP_B.start, HOP_B.duration, HOP_B.height);
      squashTarget =
        -bump(e, 0, HOP_A.start, 0.09) +
        bump(e, HOP_A.start, HOP_A.duration, 0.05) +
        bump(e, HOP_B.start, HOP_B.duration, 0.02) -
        bump(e, LAND_A.start, LAND_A.duration, LAND_A.depth) -
        bump(e, LAND_B.start, LAND_B.duration, LAND_B.depth);
      jaw = BARKS.reduce((sum, bark) => sum + bump(e, bark.at, bark.duration, bark.open), 0);
      // Уши: подхватило в прыжке, при приземлении — затухающие колебания
      earFlop =
        bump(e, 0, 0.1, 0.7) -
        (e >= LAND_A.start ? Math.exp(-6 * (e - LAND_A.start)) * Math.cos(2 * Math.PI * 2.6 * (e - LAND_A.start)) : 0);
      joy = Math.exp(-Math.max(0, e) / 1.1);
      // Голова: сперва на одно плечо, потом на другое
      headSwing = e < 0.5 ? 0.2 * Math.sin((Math.PI * e) / 0.5) : -0.11 * bump(e, 0.5, 0.45, 1);
      lean = -0.08 * bump(e, HOP_A.start, HOP_A.duration, 1);
    }
    this.lift = approach(this.lift, liftTarget, 34, dt);
    this.squash = approach(this.squash, squashTarget, 34, dt);

    /* Игра с мячиком */
    let pawL = 0;
    let pawR = 0;
    let reachL = 0;
    let reachR = 0;
    let track = 0;
    let ballYaw = 0;
    let ballPitch = 0;
    if (this.phase === 'fetch') {
      const f = t - this.fetchAt;
      // Лапа: поднимается, тянется к точке ловли и держит мячик, затем возвращается на землю
      const up = smooth((f - 0.1) / 0.35) * (1 - smooth((f - 1.8) / 0.35));
      const reach = smooth((f - 0.4) / 0.35) * (1 - smooth((f - 1.72) / 0.22));
      if (this.fetchSide === 1) {
        pawL = up;
        reachL = reach;
      } else {
        pawR = up;
        reachR = reach;
      }
      lean = 0.1 * reach;
      const ball = this.ballAt(f, this.fetchSide);
      stage.setBall(ball, ball.scale, ball.squash);
      if (this.ballPrev) stage.spinBall(ball.x - this.ballPrev.x, ball.z - this.ballPrev.z);
      this.ballPrev = { x: ball.x, y: ball.y, z: ball.z };
      // Глаза и голова следят за мячиком до самого возврата на кнопку
      track = smooth(f / 0.2) * (1 - smooth((f - 2.15) / 0.2));
      [ballYaw, ballPitch] = stage.lookAngles(ball.x, ball.y, ball.z);
      ballYaw = clamp(ballYaw, -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT);
      ballPitch = clamp(ballPitch, HEAD_PITCH_MIN, HEAD_PITCH_MAX);
      joy = Math.max(joy, bump(f, FETCH.pressAt, 0.55, 1));

      if (f < FETCH.throwEnd) this.setStep('throw');
      else if (f < FETCH.pressAt) this.setStep('bounce');
      else if (f < FETCH.returnAt) {
        if (this.step !== 'catch') {
          this.setStep('catch');
          this.burst(3);
        }
      } else if (f < FETCH.end) this.setStep('return');
      else this.finishFetch();
    }

    /* Голова: покой + реплика + наклон набок и взгляд на курсор + слежение за мячиком */
    let yaw = HEAD_YAW;
    let pitch = 0;
    let roll = this.attentive * this.attentiveTilt;
    const gesture = this.gesture;
    if (gesture) {
      const w = Math.sin(Math.PI * clamp((t - gesture.start) / gesture.duration, 0, 1));
      yaw += gesture.yaw * w;
      pitch += gesture.pitch * w;
      roll += gesture.roll * w;
    }
    yaw += this.attentive * this.pointer.yaw;
    pitch += this.attentive * this.pointer.pitch;
    yaw = lerp(yaw, ballYaw, track);
    pitch = lerp(pitch, ballPitch, track);
    this.headYaw = approach(this.headYaw, yaw, 9, dt);
    this.headPitch = approach(this.headPitch, pitch, 9, dt);
    this.headRoll = approach(this.headRoll, roll, 8, dt);

    /* Хвост: скорость и размах растут с вниманием и радостью */
    const wagSpeed = 1.1 + 1.6 * this.attentive + 3.8 * joy;
    const wagAmp = 0.05 + 0.2 * this.attentive + 0.4 * joy;
    this.wagPhase += dt * 2 * Math.PI * wagSpeed;
    const full = clamp(this.attentive + joy, 0, 1);
    for (let i = 0; i < this.tail.length; i++) {
      const weight = lerp(TAIL_TIP[i] ?? 0, TAIL_FULL[i] ?? 1, full);
      this.tail[i] = wagAmp * weight * Math.sin(this.wagPhase - i * 0.55);
    }

    /* Поза */
    const pose = this.pose;
    pose.lift = this.lift;
    pose.squash = this.squash;
    pose.lean = lean;
    pose.breath = 0.5 - 0.5 * Math.cos(this.breathPhase);
    pose.headYaw = this.headYaw;
    pose.headPitch = this.headPitch;
    pose.headRoll = this.headRoll + headSwing;
    pose.eyeYaw = clamp(yaw - this.headYaw, -EYE_YAW_LIMIT, EYE_YAW_LIMIT) * 0.8;
    pose.eyePitch = clamp(pitch - this.headPitch, -EYE_PITCH_LIMIT, EYE_PITCH_LIMIT);
    pose.blink = this.blink;
    pose.earLift = clamp(Math.max(this.attentive, joy * 0.8), 0, 1);
    pose.earFlop = clamp(earFlop, -1, 1);
    pose.browRaise = clamp(this.attentive * 0.8 + joy, 0, 1);
    pose.pant = Math.sin(t * 2 * Math.PI * 2.3);
    pose.tongue = clamp(Math.max(this.attentive, joy), 0, 1);
    pose.jaw = clamp(0.2 * this.attentive + 0.04 * this.attentive * pose.pant + jaw, 0, 1);
    pose.pawL = pawL;
    pose.pawR = pawR;
    pose.reachL = reachL;
    pose.reachR = reachR;
  }

  private updateBlink(t: number): void {
    if (this.blinkStart < 0) {
      if (t < this.nextBlink) return;
      this.blinkStart = t;
      this.doubleBlink = Math.random() < 0.22;
    }
    const u = (t - this.blinkStart) / BLINK_TIME;
    if (u >= 1) {
      this.blink = 0;
      this.blinkStart = -1;
      // Иногда моргает дважды подряд
      this.nextBlink = this.doubleBlink ? t + 0.1 : t + random(BLINK_MIN, BLINK_MAX);
      this.doubleBlink = false;
      return;
    }
    this.blink = Math.sin(Math.PI * u);
  }

  /** Реплика в покое: наклон головы набок или медленный взгляд в сторону. */
  private updateGesture(t: number): void {
    const gesture = this.gesture;
    if (gesture) {
      if (t - gesture.start >= gesture.duration) this.gesture = null;
      return;
    }
    // Пока щенком занимаются, реплики не нужны
    if (this.attentive > 0.05 || this.phase !== 'idle' || t < this.nextGesture) return;
    const duration = random(1.4, 2.4);
    this.gesture =
      Math.random() < 0.5
        ? { start: t, duration, yaw: 0, pitch: 0, roll: random(0.06, 0.1) * (Math.random() < 0.5 ? -1 : 1) }
        : { start: t, duration, yaw: random(0.12, 0.2) * (Math.random() < 0.5 ? -1 : 1), pitch: random(-0.04, 0.06), roll: 0 };
    this.nextGesture = t + random(GESTURE_MIN, GESTURE_MAX);
  }

  /** Где мячик через f секунд после броска. */
  private ballAt(f: number, side: 1 | -1): BallState {
    const from = this.ballHome;
    const target = this.catchPoints?.[side === 1 ? 0 : 1] ?? { x: 0.4 * side, y: 0.17, z: 0.7 };
    const arc = (a: Point3, b: Point3, u: number, height: number, scale = 1): BallState => ({
      x: lerp(a.x, b.x, u),
      y: lerp(a.y, b.y, u) + height * 4 * u * (1 - u),
      z: lerp(a.z, b.z, u),
      scale,
      squash: 1,
    });
    if (f < FETCH.throwEnd) return arc(from, target, f / FETCH.throwEnd, FETCH_ARC);
    if (f < FETCH.bounce1End) return arc(target, target, (f - FETCH.throwEnd) / (FETCH.bounce1End - FETCH.throwEnd), BOUNCE_1);
    if (f < FETCH.bounce2End) return arc(target, target, (f - FETCH.bounce1End) / (FETCH.bounce2End - FETCH.bounce1End), BOUNCE_2);
    if (f < FETCH.returnAt) {
      // Лапа накрывает мячик — он чуть сплющен, пока лапа на нём
      const pressed = f > FETCH.pressAt + 0.08 && f < FETCH.returnAt - 0.12 ? 0.78 : 1;
      return { ...target, scale: 1, squash: pressed };
    }
    const u = (f - FETCH.returnAt) / (FETCH.end - FETCH.returnAt);
    return arc(target, from, u, RETURN_ARC, 1 - smooth((u - 0.7) / 0.3));
  }

  /* ---------------------------------------------------------------- диагностика (только data-puppy-debug) */

  private debugApi(stage: PuppyStage): PuppyDebug {
    return {
      stats: () => ({
        ready: Boolean(this.stage),
        enabled: this.enabled,
        sound: this.sound,
        coarse: this.coarse,
        phase: this.phase,
        fetchStep: this.step,
        frames: this.frames,
        stage: stage.info(),
      }),
      pose: () => ({
        state: this.phase === 'fetch' ? `fetch:${this.step}` : this.phase,
        frames: this.frames,
        lift: this.pose.lift,
        squash: this.pose.squash,
        headYaw: this.pose.headYaw,
        headPitch: this.pose.headPitch,
        headRoll: this.pose.headRoll,
        earLift: this.pose.earLift,
        earFlop: this.pose.earFlop,
        jaw: this.pose.jaw,
        tongue: this.pose.tongue,
        blink: this.pose.blink,
        breath: this.pose.breath,
        tail: [...this.pose.tail],
        pawL: this.pose.pawL,
        pawR: this.pose.pawR,
        reachL: this.pose.reachL,
        reachR: this.pose.reachR,
        ball: stage.ballPosition(),
      }),
      renderBark: async () => {
        const context = new OfflineAudioContext(1, Math.ceil(48000 * 0.9), 48000);
        scheduleBark(context, createVoiceOutput(context), 0.02);
        return Array.from((await context.startRendering()).getChannelData(0));
      },
      setView: (view) => {
        stage.setView(view);
        this.updateSilhouette();
        stage.render(this.pose);
      },
      project: (x, y, z) => stage.project(x, y, z),
      catchPoint: (side) => {
        const point = this.catchPoints?.[side === 1 ? 0 : 1];
        return point ? [point.x, point.y, point.z] : null;
      },
      pause: () => this.stopLoop(),
      resume: () => this.startLoop(),
      step: (seconds) => {
        const step = 1 / 60;
        for (let left = seconds; left > 1e-9; left -= step) this.update(Math.min(step, left), stage);
      },
      draw: () => stage.render(this.pose),
    };
  }
}
