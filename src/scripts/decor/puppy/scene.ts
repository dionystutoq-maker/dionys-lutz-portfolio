/**
 * Сцена щенка: WebGLRenderer (прозрачный холст, сглаживание, devicePixelRatio не выше 2), камера,
 * трёхточечный свет, контактная тень и мячик. Один кадр = применить позу и отрисовать; цикл
 * ведёт контроллер (controller.ts).
 *
 * Свет:
 *   HemisphereLight  — мягкое заполнение: тёплое «небо» и «пол» цвета камня сайта;
 *   key               — тёплый ключевой справа-сверху-спереди с мягкими тенями;
 *   fill              — холодная подсветка слева, без теней;
 *   rim               — тёплый контровой сзади-слева: очерчивает шерсть на любом фоне,
 *                      в том числе на тёмных панелях сайта.
 *
 * Тень на земле — ShadowMaterial (видна только тень, остальное прозрачно) плюс мягкий
 * градиентный круг под корпусом: пока щенок в воздухе, обе тают.
 */
import * as THREE from 'three';
import type { PuppyRig } from './model.ts';
import { applyPose, restPose, type Pose } from './pose.ts';

/** Радиус мячика в единицах сцены. */
export const BALL_RADIUS = 0.17;

export interface StageInfo {
  gl: 'webgl2' | '';
  /** Строка графического процессора (для отчётов и тестов). */
  gpu: string;
  calls: number;
  triangles: number;
  dpr: number;
  width: number;
  height: number;
}

export interface View {
  /** Высота точки, в которую смотрит камера. */
  targetY: number;
  distance: number;
  /** Азимут и наклон камеры в радианах. */
  yaw: number;
  pitch: number;
}

/** Точка в мире сцены — простыми числами: контроллер работает без Three.js. */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Камера: левее центра (виден хвост) и чуть выше — как смотрит человек на сидящего щенка. */
const CAMERA: View & { fov: number } = { fov: 30, targetY: 1.14, distance: 5.8, yaw: -0.2, pitch: 0.2 };
/** Предел devicePixelRatio: на смартфонах с плотностью 3× и выше этого достаточно. */
const MAX_DPR = 2;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/* ---------- Текстуры ---------- */

function ballTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = ctx.createLinearGradient(0, 0, 0, 128);
    base.addColorStop(0, '#e6f06e');
    base.addColorStop(0.5, '#cfe044');
    base.addColorStop(1, '#a6bf2c');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 128);
    // Шов теннисного мячика: две встречные синусоиды
    ctx.strokeStyle = '#f7f9ee';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 4) {
        const y = 64 + sign * 34 * Math.sin((x / 256) * Math.PI * 2);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Мягкий градиентный круг — «амбиентная» тень под корпусом. */
function blobTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(12, 21, 18, 0.36)');
    gradient.addColorStop(0.55, 'rgba(12, 21, 18, 0.17)');
    gradient.addColorStop(1, 'rgba(12, 21, 18, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

/* ---------- Силуэт: выпуклая оболочка и упрощение контура ---------- */

/** Выпуклая оболочка (алгоритм Эндрю): на вход [x0, y0, x1, y1, …], на выход — в том же виде. */
function convexHull(points: number[]): number[] {
  const sorted: Array<[number, number]> = [];
  for (let i = 0; i + 1 < points.length; i += 2) sorted.push([points[i] ?? 0, points[i + 1] ?? 0]);
  sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, point, lower[lower.length - 1]!) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: Array<[number, number]> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const point = sorted[i];
    if (!point) continue;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, point, upper[upper.length - 1]!) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper].flat();
}

type Point = [number, number];

/** Дуглас — Пеккер для незамкнутой ломаной. */
function simplifyOpen(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const a = points[first]!;
    const b = points[last]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    let far = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = Math.abs(dy * points[i]![0] - dx * points[i]![1] + b[0] * a[1] - b[1] * a[0]) / length;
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
  return points.filter((_, index) => keep[index] === 1);
}

/** Замкнутый контур: делится в двух самых удалённых точках, каждая половина упрощается отдельно. */
function simplifyClosed(points: Point[], epsilon: number): Point[] {
  if (points.length < 4) return points;
  let far = 0;
  let split = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i]![0] - points[0]![0], points[i]![1] - points[0]![1]);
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

/* ---------- Сцена ---------- */

export class PuppyStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly raycaster = new THREE.Raycaster();
  /** Рабочий вектор: пересчёты точек в методах сцены. */
  private readonly scratch = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  /** Плоскость, на которой лежит мячик: y = BALL_RADIUS. */
  private readonly ballPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_RADIUS);
  private readonly shadowMaterial: THREE.ShadowMaterial;
  private readonly blob: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ballMaterial: THREE.MeshStandardMaterial;
  private readonly ballGeometry: THREE.SphereGeometry;
  private readonly textures: THREE.Texture[];
  readonly ball: THREE.Mesh;
  private view: View = { targetY: CAMERA.targetY, distance: CAMERA.distance, yaw: CAMERA.yaw, pitch: CAMERA.pitch };
  private width = 0;
  private height = 0;

  /** Контекст потерян (уснул драйвер, слишком много контекстов) и восстановлен. */
  onContextLost: () => void = () => {};
  onContextRestored: () => void = () => {};

  /** Бросает ошибку, если браузер не даёт WebGL2: контейнер ловит её и прячет виджет. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly rig: PuppyRig,
  ) {
    // Сначала просим контекст сами: без WebGL2 конструктор Three.js успевает трижды написать в консоль
    const attributes: WebGLContextAttributes = { alpha: true, antialias: true };
    if (!canvas.getContext('webgl2', attributes)) throw new Error('WebGL2 недоступен');
    this.renderer = new THREE.WebGLRenderer({ canvas, ...attributes });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Нейтральное отображение: сохраняет цвет и насыщенность — тёмная шерсть не уходит в чёрное
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    // VSM: тень размывается двумя проходами — кромка гладкая, без зерна (в кадре 140×150 это важно)
    this.renderer.shadowMap.type = THREE.VSMShadowMap;

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.5, 30);

    /* Свет */
    this.scene.add(new THREE.HemisphereLight(0xfff3e0, 0xb9ae9a, 1.5));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.3);
    key.position.set(2.6, 4.6, 3.6);
    key.castShadow = true;
    // Карта 512² хватает на кадр 140×150 с запасом; VSM размывает её двумя проходами,
    // поэтому карта небольшая, а выборок немного — на смартфонах это ощутимо
    key.shadow.mapSize.set(512, 512);
    key.shadow.radius = 5;
    key.shadow.blurSamples = 8;
    key.shadow.camera.left = -2;
    key.shadow.camera.right = 2;
    key.shadow.camera.top = 2.4;
    key.shadow.camera.bottom = -1.6;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 14;
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.02;
    key.target.position.set(0, 0.6, 0);
    this.scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xd6e4ff, 0.9);
    fill.position.set(-3, 1.6, 3.2);
    const rim = new THREE.DirectionalLight(0xffb877, 3.2);
    rim.position.set(-1.8, 3.2, -3.8);
    this.scene.add(fill, rim);

    /* Щенок: отбрасывает тень и сам принимает мягкие тени (уши на голове, лапы на груди) */
    rig.root.rotation.y = -0.12;
    rig.root.traverse((child) => {
      if (child instanceof THREE.Mesh) child.receiveShadow = true;
    });
    applyPose(rig, restPose());
    this.scene.add(rig.root);

    /* Земля: только тень (ShadowMaterial) плюс градиентный круг под корпусом */
    this.shadowMaterial = new THREE.ShadowMaterial({ color: 0x0c1512, opacity: 0.3, depthWrite: false });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), this.shadowMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    const blobMap = blobTexture();
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 1.7),
      new THREE.MeshBasicMaterial({ map: blobMap, transparent: true, depthWrite: false }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.set(0, 0.004, -0.12);
    this.blob.renderOrder = 1;
    this.scene.add(ground, this.blob);

    /* Мячик */
    const map = ballTexture();
    this.textures = [map, blobMap];
    this.ballGeometry = new THREE.SphereGeometry(BALL_RADIUS, 28, 18);
    this.ballMaterial = new THREE.MeshStandardMaterial({ map, roughness: 0.72 });
    this.ball = new THREE.Mesh(this.ballGeometry, this.ballMaterial);
    this.ball.castShadow = true;
    this.ball.visible = false;
    this.scene.add(this.ball);

    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.resize();
  }

  private readonly onLost = (event: Event): void => {
    event.preventDefault();
    this.onContextLost();
  };

  private readonly onRestored = (): void => {
    this.onContextRestored();
  };

  /** Подгоняет холст под CSS-размер контейнера. Возвращает true, если размер изменился. */
  resize(): boolean {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    if (width === this.width && height === this.height) return false;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.placeCamera();
    return true;
  }

  private placeCamera(): void {
    const { targetY, distance, yaw, pitch } = this.view;
    const flat = Math.cos(pitch) * distance;
    this.camera.position.set(Math.sin(yaw) * flat, targetY + Math.sin(pitch) * distance, Math.cos(yaw) * flat);
    this.camera.lookAt(0, targetY, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Камера под другим углом — для осмотра модели в тестах. */
  setView(view: Partial<View>): void {
    this.view = { ...this.view, ...view };
    this.placeCamera();
  }

  /** Кадр: поза → риг, тень тает с высотой прыжка. */
  render(pose: Pose): void {
    applyPose(this.rig, pose);
    const lift = clamp(pose.lift / 0.32, 0, 1);
    this.shadowMaterial.opacity = 0.3 * (1 - 0.5 * lift);
    this.blob.material.opacity = 1 - 0.55 * lift;
    this.blob.scale.setScalar(1 - 0.12 * lift);
    this.renderer.render(this.scene, this.camera);
  }

  /** Мячик: положение в мире, масштаб (0 — спрятан) и сжатие по вертикали (лапа накрыла). */
  setBall(position: Point3 | null, scale = 1, squash = 1): void {
    this.ball.visible = position !== null && scale > 0.001;
    if (!position) return;
    this.ball.position.set(position.x, position.y, position.z);
    this.ball.scale.set(scale, scale * squash, scale);
  }

  ballPosition(): Point3 | null {
    if (!this.ball.visible) return null;
    return { x: this.ball.position.x, y: this.ball.position.y, z: this.ball.position.z };
  }

  spinBall(dx: number, dz: number): void {
    // Качение: поворот вокруг оси, перпендикулярной перемещению по земле
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-5) return;
    this.axis.set(dz, 0, -dx).normalize();
    this.ball.rotateOnWorldAxis(this.axis, distance / BALL_RADIUS);
  }

  /** Куда проецируется точка мира: нормализованные координаты холста (−1…1). */
  project(x: number, y: number, z: number): [number, number] {
    const ndc = this.scratch.set(x, y, z).project(this.camera);
    return [ndc.x, ndc.y];
  }

  /** Точка на земле мячика, которая видна в точке холста (координаты окна). */
  groundPointAt(clientX: number, clientY: number): Point3 | null {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const point = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.ballPlane, point)) return null;
    return { x: point.x, y: point.y, z: point.z };
  }

  /** Где стоит стопа, когда лапа вытянута вперёд: туда прилетает мячик. */
  catchPoint(side: 1 | -1): Point3 {
    const pose = restPose();
    if (side === 1) {
      pose.pawL = 1;
      pose.reachL = 1;
    } else {
      pose.pawR = 1;
      pose.reachR = 1;
    }
    applyPose(this.rig, pose);
    this.rig.root.updateMatrixWorld(true);
    const leg = this.rig.legs[side === 1 ? 0 : 1];
    const sole = leg.paw.localToWorld(new THREE.Vector3(0, -0.095, 0.1));
    applyPose(this.rig, restPose());
    this.rig.root.updateMatrixWorld(true);
    return { x: sole.x, y: BALL_RADIUS, z: sole.z + 0.03 };
  }

  /** Углы поворота головы (yaw, pitch), чтобы посмотреть из корня на точку мира. */
  lookAngles(x: number, y: number, z: number): [number, number] {
    this.scratch.set(x, y, z);
    this.rig.root.worldToLocal(this.scratch);
    const dx = this.scratch.x;
    const dy = this.scratch.y - 1.55;
    const dz = this.scratch.z - 0.1;
    return [Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz))];
  }

  /**
   * Силуэт щенка в покое — полигон для clip-path кнопки. Каждая объёмная часть выпукла,
   * поэтому её проекция — выпуклая оболочка спроецированных вершин; маска в полразрешения
   * читается построчно, и контур упрощается. Возвращают проценты сторон холста.
   */
  silhouette(): string | null {
    const width = this.width;
    const height = this.height;
    if (!width || !height) return null;
    const mw = Math.max(2, Math.round(width / 2));
    const mh = Math.max(2, Math.round(height / 2));
    const mask = document.createElement('canvas');
    mask.width = mw;
    mask.height = mh;
    const ctx = mask.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    applyPose(this.rig, restPose());
    this.rig.root.updateMatrixWorld(true);

    const vertex = new THREE.Vector3();
    const sampled: number[] = [];
    ctx.fillStyle = '#fff';
    for (const mesh of this.rig.solids) {
      const positions = mesh.geometry.getAttribute('position');
      const stride = Math.max(1, Math.floor(positions.count / 200));
      sampled.length = 0;
      for (let i = 0; i < positions.count; i += stride) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).project(this.camera);
        sampled.push(((vertex.x + 1) / 2) * mw, ((1 - vertex.y) / 2) * mh);
      }
      const hull = convexHull(sampled);
      if (hull.length < 6) continue;
      ctx.beginPath();
      ctx.moveTo(hull[0]!, hull[1]!);
      for (let i = 2; i < hull.length; i += 2) ctx.lineTo(hull[i]!, hull[i + 1]!);
      ctx.closePath();
      ctx.fill();
    }

    const data = ctx.getImageData(0, 0, mw, mh).data;
    const right: Point[] = [];
    const left: Point[] = [];
    for (let y = 0; y < mh; y++) {
      let minX = -1;
      let maxX = -1;
      for (let x = 0; x < mw; x++) {
        if (data[(y * mw + x) * 4 + 3]! > 40) {
          if (minX < 0) minX = x;
          maxX = x;
        }
      }
      if (minX < 0) continue;
      // Полпикселя маски (пиксель холста) наружу: силуэт с запасом
      right.push([maxX + 1.5, y + 0.5]);
      left.push([minX - 0.5, y + 0.5]);
    }
    if (right.length < 6) return null;
    left.reverse();
    const contour = simplifyClosed([...right, ...left], 1.3);
    return `polygon(${contour.map(([x, y]) => `${((x / mw) * 100).toFixed(1)}% ${((y / mh) * 100).toFixed(1)}%`).join(', ')})`;
  }

  info(): StageInfo {
    const gl = this.renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gl: 'webgl2',
      gpu: debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '',
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      dpr: this.renderer.getPixelRatio(),
      width: this.width,
      height: this.height,
    };
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    for (const texture of this.textures) texture.dispose();
    this.ballGeometry.dispose();
    this.ballMaterial.dispose();
    this.blob.geometry.dispose();
    this.blob.material.dispose();
    this.rig.dispose();
    this.renderer.dispose();
  }
}
