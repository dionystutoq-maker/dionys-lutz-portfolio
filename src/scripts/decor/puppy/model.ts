/**
 * Сидящий щенок из примитивов Three.js: сферы-эллипсоиды и капсулы, как у виниловой игрушки.
 *
 * Окрас повторяет фотографию владельца: дымчато-чёрная шерсть с холодным отливом, кремовая
 * полоска на лбу, морда, грудка и лапки. Пропорции «детской схемы»: крупная голова со щеками,
 * большие глаза, короткая морда, висячие уши до подбородка, толстые лапки.
 *
 * Отметины (полоска, грудка, линия рта) — не отдельные фигуры, а рисунок в текстуре сферы
 * черепа, груди и морды: лежат на поверхности, без швов и гребней. У сферы Three.js передняя
 * точка — u = 0.25; верх холста — макушка.
 *
 * Каждая часть сидит под своим узлом (pivot) — точкой вращения: туловище, грудная клетка,
 * голова, левое и правое ухо, веки, нижняя челюсть, язык, передние лапы (плечо и локоть),
 * хвост из шести звеньев. Модель ничего не знает о состояниях щенка: позу задаёт applyPose (pose.ts).
 *
 * Оси: Y — вверх, Z — к зрителю, X — вправо на экране (левый бок щенка — +X). Начало координат —
 * земля между передними лапами; щенок в холке ≈ 2.3 единицы. Общая геометрия — две сферы-«болванки»:
 * все эллипсоиды их неравномерные масштабы.
 */
import * as THREE from 'three';

export interface LegRig {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  /** Стопа: по её положению мячик «накрывается» при ловле. */
  paw: THREE.Group;
  side: 1 | -1;
}

export interface EarRig {
  pivot: THREE.Group;
  /** Поза покоя: ухо висит вдоль головы. */
  rest: THREE.Euler;
  side: 1 | -1;
}

export interface EyeRig {
  /** Зрачок на собственном узле: поворачивается в пределах глазного яблока. */
  pupil: THREE.Group;
  /** Веко — сферический колпак чуть больше глаза; вращается вокруг центра глаза. */
  lid: THREE.Mesh;
}

export interface BrowRig {
  mesh: THREE.Mesh;
  rest: THREE.Vector3;
}

export interface PuppyRig {
  /** Корень: стоит на земле. Прыжок и сплющивание — здесь. */
  root: THREE.Group;
  /** Туловище: таз, бёдра, задние стопы, основание хвоста. */
  body: THREE.Group;
  /** Грудная клетка: узел дыхания, в нём — передние лапы, шея и голова. */
  chest: THREE.Group;
  /** Дышит: грудь в одном узле — масштаб не тянет голову и лапы. */
  breath: THREE.Group;
  head: THREE.Group;
  ears: [EarRig, EarRig];
  eyes: [EyeRig, EyeRig];
  brows: [BrowRig, BrowRig];
  /** Нижняя челюсть (подбородок). */
  jaw: THREE.Group;
  /** Язык — в челюсти, ходит вместе с ней. */
  tongue: THREE.Group;
  tongueMesh: THREE.Mesh;
  nose: THREE.Mesh;
  legs: [LegRig, LegRig];
  /** Хвост от основания к кончику. */
  tail: THREE.Group[];
  tailRest: THREE.Euler[];
  /** Объёмные части, по которым строится силуэт для клика. */
  solids: THREE.Mesh[];
  /** Исходные значения, к которым поза добавляет свои. */
  rest: {
    shoulderY: number;
    head: THREE.Vector3;
    tonguePosition: THREE.Vector3;
    tongueScale: THREE.Vector3;
  };
  dispose(): void;
}

/* ---------- Палитра ---------- */
const FUR = 0x2b3039;
/** Отлив шерсти на контражуре: холодный, как подсвеченная чёрная шерсть. */
const FUR_SHEEN = 0x93a8c8;
const FUR_INNER_EAR = 0x4a3b37;
const BROW = 0x3d4450;
const CREAM = 0xf0e8d9;
const MOUTH_LINE = 0x1b191e;
const NOSE = 0x15151a;
const IRIS = 0x5c3418;
const PUPIL = 0x08070b;
const TONGUE = 0xf4a0ae;
const MOUTH = 0x5e2430;

interface Materials {
  fur: THREE.MeshPhysicalMaterial;
  /** Шерсть с отметиной: череп (полоска) и грудь (грудка). */
  skull: THREE.MeshPhysicalMaterial;
  chest: THREE.MeshPhysicalMaterial;
  /** Кремовая морда с нарисованной линией рта. */
  muzzle: THREE.MeshPhysicalMaterial;
  cream: THREE.MeshPhysicalMaterial;
  innerEar: THREE.MeshStandardMaterial;
  brow: THREE.MeshStandardMaterial;
  nose: THREE.MeshPhysicalMaterial;
  iris: THREE.MeshPhysicalMaterial;
  pupil: THREE.MeshStandardMaterial;
  glint: THREE.MeshBasicMaterial;
  tongue: THREE.MeshStandardMaterial;
  mouth: THREE.MeshStandardMaterial;
}

/* ---------- Текстуры отметин ---------- */

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Холст с основой нужного цвета; paint рисует отметину. Координаты — доли ширины и высоты. */
function coatCanvas(base: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = hex(base);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    paint(ctx);
  }
  return canvas;
}

/** Мягкая кромка: холст перерисовывается сам на себя с размытием (если Canvas2D его поддерживает). */
function soften(ctx: CanvasRenderingContext2D, blur: string): void {
  ctx.filter = blur;
  ctx.drawImage(ctx.canvas, 0, 0);
  ctx.filter = 'none';
}

/**
 * Полоска на лбу: от темени (v ≈ 0.04) вниз между глаз (v ≈ 0.6), узкая сверху и широкая
 * к морде, с лёгкой волной по краям — как настоящая отметина. Нижний конец уходит под
 * кремовую морду, поэтому шов не виден.
 */
function skullCanvas(): HTMLCanvasElement {
  return coatCanvas(FUR, (ctx) => {
    const center = 0.25 * 512;
    const top = 0.04 * 256;
    const bottom = 0.6 * 256;
    const edge = (t: number, phase: number): number => 4 + 17 * t + 2 * Math.sin(t * 19 + phase);
    ctx.fillStyle = hex(CREAM);
    ctx.beginPath();
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = top + (bottom - top) * t;
      if (i === 0) ctx.moveTo(center + edge(t, 0), y);
      else ctx.lineTo(center + edge(t, 0), y);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      ctx.lineTo(center - edge(t, 1.4) * 0.9, top + (bottom - top) * t);
    }
    ctx.closePath();
    ctx.fill();
    // Над темени полоска перегибывается через макушку
    ctx.beginPath();
    ctx.ellipse(center, top + 6, edge(0, 0) * 1.25, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    soften(ctx, 'blur(1.6px)');
  });
}

/** Грудка: кремовый «нагрудник» от шеи вниз, сужающийся на нет, с зубчиками по нижнему краю. */
function chestCanvas(): HTMLCanvasElement {
  return coatCanvas(FUR, (ctx) => {
    const center = 0.25 * 512;
    const top = 0.04 * 256;
    const tip = 0.66 * 256;
    ctx.fillStyle = hex(CREAM);
    ctx.beginPath();
    ctx.moveTo(center - 54, top);
    // Правый край: плавно сужается, с двумя зубчиками шерсти
    ctx.bezierCurveTo(center - 42, top + 70, center - 27, top + 110, center - 14, tip - 44);
    ctx.lineTo(center - 23, tip - 32);
    ctx.lineTo(center - 9, tip - 24);
    ctx.lineTo(center - 10, tip - 7);
    ctx.lineTo(center, tip);
    ctx.lineTo(center + 10, tip - 7);
    ctx.lineTo(center + 9, tip - 24);
    ctx.lineTo(center + 23, tip - 32);
    ctx.lineTo(center + 14, tip - 44);
    ctx.bezierCurveTo(center + 27, top + 110, center + 42, top + 70, center + 54, top);
    ctx.closePath();
    ctx.fill();
    soften(ctx, 'blur(1.6px)');
  });
}

/**
 * Морда: кремовая, с линией рта — мягкая тёмная дуга ниже экватора сферы (v ≈ 0.75),
 * чуть приподнятая к краям. Когда челюсть открывается, линия остаётся краем верхней губы.
 */
function muzzleCanvas(): HTMLCanvasElement {
  return coatCanvas(CREAM, (ctx) => {
    ctx.strokeStyle = hex(MOUTH_LINE);
    ctx.lineWidth = 9;
    ctx.beginPath();
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = (0.25 + (t - 0.5) * 0.21) * 512;
      const y = (0.745 + 0.05 * (2 * t - 1) ** 2) * 256;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    soften(ctx, 'blur(1.4px)');
  });
}

/* ---------- Материалы ---------- */

function makeMaterials(): { mats: Materials; textures: THREE.Texture[] } {
  // Шерсть — с «sheen»: бархатистый кант по краям форм, как шерсть на контражуре
  const fur = (color: number, sheenColor: number): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.84,
      metalness: 0,
      sheen: 0.55,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color(sheenColor),
    });
  const base = fur(FUR, FUR_SHEEN);
  const cream = fur(CREAM, 0xffffff);
  const skullMap = new THREE.CanvasTexture(skullCanvas());
  const chestMap = new THREE.CanvasTexture(chestCanvas());
  const muzzleMap = new THREE.CanvasTexture(muzzleCanvas());
  for (const texture of [skullMap, chestMap, muzzleMap]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
  }
  // Отметина несёт цвет — цвет материала белый
  const marked = (map: THREE.Texture, source: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial => {
    const material = source.clone();
    material.color.set(0xffffff);
    material.map = map;
    return material;
  };
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff });
  // Блики не зависят ни от света, ни от тонмаппинга: всегда чисто-белые точки
  glint.toneMapped = false;
  return {
    textures: [skullMap, chestMap, muzzleMap],
    mats: {
      fur: base,
      skull: marked(skullMap, base),
      chest: marked(chestMap, base),
      muzzle: marked(muzzleMap, cream),
      cream,
      innerEar: new THREE.MeshStandardMaterial({ color: FUR_INNER_EAR, roughness: 0.9 }),
      brow: new THREE.MeshStandardMaterial({ color: BROW, roughness: 0.9 }),
      nose: new THREE.MeshPhysicalMaterial({ color: NOSE, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }),
      iris: new THREE.MeshPhysicalMaterial({ color: IRIS, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02 }),
      pupil: new THREE.MeshStandardMaterial({ color: PUPIL, roughness: 0.15 }),
      glint,
      tongue: new THREE.MeshStandardMaterial({ color: TONGUE, roughness: 0.42 }),
      mouth: new THREE.MeshStandardMaterial({ color: MOUTH, roughness: 0.85 }),
    },
  };
}

/* ---------- Общие геометрии и помощники ---------- */
const SPHERE_HI = new THREE.SphereGeometry(1, 36, 24);
const SPHERE_LO = new THREE.SphereGeometry(1, 18, 12);
const UP = new THREE.Vector3(0, 1, 0);
const SIDES = [1, -1] as const;

function pivot(x = 0, y = 0, z = 0): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  return group;
}

/** Эллипсоид: общая сфера, растянутая на (sx, sy, sz). */
function ellipsoid(
  material: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x = 0,
  y = 0,
  z = 0,
  detail: 'hi' | 'lo' = 'hi',
): THREE.Mesh {
  const mesh = new THREE.Mesh(detail === 'hi' ? SPHERE_HI : SPHERE_LO, material);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** Капсула вдоль Y: цилиндрическая часть тянется от точки (x, y, z) вверх на length (полусферы — сверх того). */
function capsule(material: THREE.Material, radius: number, length: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 16), material);
  mesh.position.set(x, y + length / 2, z);
  mesh.castShadow = true;
  return mesh;
}

/** Отмечает объёмную часть: по таким мешам строится силуэт для клика. */
function keep(solids: THREE.Mesh[], mesh: THREE.Mesh): THREE.Mesh {
  solids.push(mesh);
  return mesh;
}

/**
 * Точка на поверхности эллипсоида по направлению (dx, dy, 1) от центра, поднятая на lift вдоль
 * нормали. Так глаза и брови всегда лежат на голове, как ни меняй её радиус.
 */
function onSurface(center: THREE.Vector3, radii: THREE.Vector3, dx: number, dy: number, lift: number): THREE.Vector3 {
  const d = new THREE.Vector3(dx, dy, 1).normalize();
  // Масштаб k, при котором (k·d / r)² = 1 — точка поверхности вдоль d
  const k = 1 / Math.sqrt((d.x / radii.x) ** 2 + (d.y / radii.y) ** 2 + (d.z / radii.z) ** 2);
  const normal = new THREE.Vector3(d.x / radii.x ** 2, d.y / radii.y ** 2, d.z / radii.z ** 2).normalize();
  return center.addScaledVector(d, k).addScaledVector(normal, lift);
}

/* ---------- Отдельные части ---------- */

/** Висячее ухо — капля: узкое у основания, широкая внизу; полотно повёрнуто наружу от головы. */
function buildEar(parent: THREE.Object3D, side: 1 | -1, mats: Materials, solids: THREE.Mesh[]): EarRig {
  const ear = pivot(side * 0.46, 0.42, 0);
  ear.rotation.order = 'YXZ';
  const rest = new THREE.Euler(0.05, side * 0.78, side * 0.26, 'YXZ');
  ear.rotation.copy(rest);
  const lobe = ellipsoid(mats.fur, 0.24, 0.31, 0.075, 0, -0.52, 0);
  lobe.rotation.z = -side * 0.12;
  ear.add(keep(solids, lobe));
  ear.add(keep(solids, ellipsoid(mats.fur, 0.155, 0.27, 0.085, 0, -0.2, 0.005)));
  // Внутренняя сторона уха: видна, когда ухо разворачивается к зрителю
  const inner = ellipsoid(mats.innerEar, 0.13, 0.2, 0.028, 0, -0.5, 0.066);
  inner.rotation.z = -side * 0.12;
  ear.add(inner);
  parent.add(ear);
  return { pivot: ear, rest, side };
}

function buildEye(parent: THREE.Object3D, position: THREE.Vector3, radius: number, mats: Materials): EyeRig {
  const eye = pivot(position.x, position.y, position.z);
  const r = radius;
  eye.add(ellipsoid(mats.iris, r, r, r, 0, 0, 0, 'lo'));

  const pupil = pivot();
  pupil.add(ellipsoid(mats.pupil, r * 0.5, r * 0.5, r * 0.34, 0, 0, r * 0.76, 'lo'));
  eye.add(pupil);

  // Блики: большой сверху-слева и маленький снизу-справа, как от окна
  eye.add(ellipsoid(mats.glint, r * 0.3, r * 0.3, r * 0.12, -r * 0.32, r * 0.36, r * 0.92, 'lo'));
  eye.add(ellipsoid(mats.glint, r * 0.14, r * 0.14, r * 0.08, r * 0.38, -r * 0.34, r * 0.9, 'lo'));

  const lid = new THREE.Mesh(new THREE.SphereGeometry(r * 1.07, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), mats.fur);
  eye.add(lid);

  parent.add(eye);
  return { pupil, lid };
}

function buildFrontLeg(parent: THREE.Object3D, side: 1 | -1, mats: Materials, solids: THREE.Mesh[]): LegRig {
  const shoulder = pivot(side * 0.24, 0.5, 0.2);
  // Плечо висит вниз от узла: цилиндр от −0.12 до −0.36, локоть на −0.44
  shoulder.add(keep(solids, capsule(mats.fur, 0.112, 0.24, 0, -0.36, 0.01)));
  shoulder.add(keep(solids, ellipsoid(mats.fur, 0.145, 0.165, 0.145, 0, -0.02, 0)));

  const elbow = pivot(0, -0.44, 0.02);
  // Предплечье в шерсти до запястья, ниже — короткий кремовый «носок» и стопа (как на фото).
  // Тёмная капсула перекрывает верх носка своей полусферой — кромка получается скруглённой,
  // без светлого кольца на стыке
  elbow.add(keep(solids, capsule(mats.cream, 0.102, 0.2, 0, -0.56, 0.02)));
  elbow.add(keep(solids, capsule(mats.fur, 0.107, 0.44, 0, -0.45, 0.02)));
  shoulder.add(elbow);

  const paw = pivot(0, -0.5, 0.04);
  paw.add(keep(solids, ellipsoid(mats.cream, 0.17, 0.105, 0.24, 0, -0.095, 0.1)));
  // Пальцы: три бугорка на передней кромке стопы
  paw.add(ellipsoid(mats.cream, 0.062, 0.058, 0.07, -0.085, -0.135, 0.26, 'lo'));
  paw.add(ellipsoid(mats.cream, 0.064, 0.06, 0.075, 0, -0.142, 0.29, 'lo'));
  paw.add(ellipsoid(mats.cream, 0.062, 0.058, 0.07, 0.085, -0.135, 0.26, 'lo'));
  elbow.add(paw);

  parent.add(shoulder);
  return { shoulder, elbow, paw, side };
}

/**
 * Хвост: пять звеньев-капсул вдоль локальной оси Z, длинных и тонких — перо, широкое к середине.
 * Явная система координат: локальная Z — назад и влево (к зрителю-влево), Y — как можно выше;
 * изгибы вокруг X поднимают хвост, вокруг Y — закручивают его вокруг левого бедра в кадр.
 */
function buildTail(parent: THREE.Object3D, mats: Materials, solids: THREE.Mesh[]): { joints: THREE.Group[]; rest: THREE.Euler[] } {
  const base = pivot(0, 0.12, -0.5);
  const along = new THREE.Vector3(-0.85, 0.3, -0.43).normalize();
  base.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(along, new THREE.Vector3(0, 0, 0), UP));
  parent.add(base);

  const shape = [
    { radius: 0.062, length: 0.19, rise: -0.04, curl: 0.07 },
    { radius: 0.075, length: 0.2, rise: -0.11, curl: 0.11 },
    { radius: 0.088, length: 0.2, rise: -0.18, curl: 0.13 },
    { radius: 0.098, length: 0.19, rise: -0.23, curl: 0.13 },
    { radius: 0.1, length: 0.18, rise: -0.25, curl: 0.12 },
    { radius: 0.08, length: 0.15, rise: -0.22, curl: 0.1 },
  ];
  const joints: THREE.Group[] = [];
  const rest: THREE.Euler[] = [];
  let parentJoint: THREE.Object3D = base;
  let offset = 0;
  for (const segment of shape) {
    const joint = pivot(0, 0, offset);
    const mesh = keep(solids, capsule(mats.fur, segment.radius, segment.length));
    // Капсула построена вдоль Y; поворачиваем её в локальную ось Z — и центр ставим на эту ось
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(0, 0, segment.length / 2);
    joint.add(mesh);
    const euler = new THREE.Euler(segment.rise, segment.curl, 0, 'YXZ');
    joint.rotation.copy(euler);
    rest.push(euler);
    joints.push(joint);
    parentJoint.add(joint);
    parentJoint = joint;
    offset = segment.length;
  }
  joints[5]?.add(keep(solids, ellipsoid(mats.fur, 0.08, 0.08, 0.09, 0, 0, offset)));
  return { joints, rest };
}

/* ---------- Сборка ---------- */

export function buildPuppy(): PuppyRig {
  const { mats, textures } = makeMaterials();
  const solids: THREE.Mesh[] = [];

  const root = new THREE.Group();

  /* Туловище: таз, бёдра (сложенные задние лапы), задние стопы */
  const body = pivot(0, 0.5, -0.22);
  root.add(body);
  body.add(keep(solids, ellipsoid(mats.fur, 0.46, 0.38, 0.44, 0, 0.04, -0.1)));
  for (const side of SIDES) {
    // Бедро — сбоку и сзади: в кадре выглядывает из-за груди
    body.add(keep(solids, ellipsoid(mats.fur, 0.3, 0.38, 0.4, side * 0.42, -0.04, -0.12)));
    // Задняя стопа смотрит вперёд из-под бедра
    const paw = pivot(side * 0.48, -0.4, 0.22);
    paw.add(keep(solids, ellipsoid(mats.cream, 0.17, 0.095, 0.3, 0, 0, 0.14)));
    paw.add(ellipsoid(mats.cream, 0.062, 0.052, 0.066, -0.08, -0.042, 0.38, 'lo'));
    paw.add(ellipsoid(mats.cream, 0.064, 0.054, 0.07, 0, -0.048, 0.42, 'lo'));
    paw.add(ellipsoid(mats.cream, 0.062, 0.052, 0.066, 0.08, -0.042, 0.38, 'lo'));
    body.add(paw);
  }

  const { joints: tail, rest: tailRest } = buildTail(body, mats, solids);

  /* Грудная клетка. Узел breath (центр груди) дышит: масштабируется вокруг себя,
     поэтому шея, голова и лапы, оставаясь в chest, не тянутся за грудью */
  const chest = pivot(0, 0.14, 0.26);
  body.add(chest);
  const breath = pivot(0, 0.36, 0.02);
  chest.add(breath);
  breath.add(keep(solids, ellipsoid(mats.chest, 0.37, 0.5, 0.37)));
  chest.add(keep(solids, ellipsoid(mats.fur, 0.27, 0.27, 0.28, 0, 0.76, 0.02)));

  const legs: [LegRig, LegRig] = [buildFrontLeg(chest, 1, mats, solids), buildFrontLeg(chest, -1, mats, solids)];

  /* Голова */
  const head = pivot(0, 0.9, 0.06);
  head.rotation.order = 'YXZ';
  chest.add(head);
  const skullCenter = new THREE.Vector3(0, 0.22, 0.02);
  const skullRadii = new THREE.Vector3(0.52, 0.48, 0.47);
  const skullPoint = (dx: number, dy: number, lift: number): THREE.Vector3 =>
    onSurface(skullCenter.clone(), skullRadii, dx, dy, lift);

  head.add(keep(solids, ellipsoid(mats.skull, skullRadii.x, skullRadii.y, skullRadii.z, skullCenter.x, skullCenter.y, skullCenter.z)));
  head.add(keep(solids, ellipsoid(mats.fur, 0.245, 0.23, 0.24, 0.32, -0.01, 0.15)));
  head.add(keep(solids, ellipsoid(mats.fur, 0.245, 0.23, 0.24, -0.32, -0.01, 0.15)));

  /* Мордочка: верхняя губа с нарисованной линией рта; за ней — тёмная пасть.
     Пасть целиком спрятана под верхней губой и подбородком: в покое видна только линия рта,
     когда челюсть опускается — раскрывается красным */
  head.add(keep(solids, ellipsoid(mats.muzzle, 0.3, 0.215, 0.255, 0, 0.0, 0.39)));
  const mouth = ellipsoid(mats.mouth, 0.15, 0.07, 0.1, 0, -0.19, 0.4, 'lo');
  mouth.castShadow = false;
  head.add(mouth);

  const nose = ellipsoid(mats.nose, 0.108, 0.084, 0.078, 0, 0.08, 0.635);
  head.add(nose);
  // Блик на мокром носу
  nose.add(ellipsoid(mats.glint, 0.022, 0.015, 0.012, -0.036, 0.028, 0.95, 'lo'));

  const eyes: [EyeRig, EyeRig] = [
    buildEye(head, skullPoint(0.42, 0.12, -0.03), 0.1, mats),
    buildEye(head, skullPoint(-0.42, 0.12, -0.03), 0.1, mats),
  ];

  // Брови — едва заметные светлые пятнышки над глазами
  const brows: [BrowRig, BrowRig] = SIDES.map((side): BrowRig => {
    const spot = skullPoint(side * 0.48, 0.78, 0.008);
    const mesh = ellipsoid(mats.brow, 0.078, 0.026, 0.03, spot.x, spot.y, spot.z, 'lo');
    mesh.rotation.z = -side * 0.3;
    head.add(mesh);
    return { mesh, rest: spot.clone() };
  }) as [BrowRig, BrowRig];

  const ears: [EarRig, EarRig] = [buildEar(head, 1, mats, solids), buildEar(head, -1, mats, solids)];

  /* Нижняя челюсть: узел у задней стенки морды; в покое подбородок прикрыт верхней губой,
     и видна только нарисованная линия рта. Язык — внутри челюсти */
  const jaw = pivot(0, -0.08, 0.22);
  jaw.add(ellipsoid(mats.cream, 0.2, 0.085, 0.2, 0, -0.12, 0.14));
  head.add(jaw);

  const tongue = pivot(0, -0.1, 0.08);
  const tongueMesh = ellipsoid(mats.tongue, 0.09, 0.034, 0.19, 0, 0.01, 0.12, 'lo');
  tongueMesh.castShadow = false;
  tongue.add(tongueMesh);
  jaw.add(tongue);

  return {
    root,
    body,
    chest,
    breath,
    head,
    ears,
    eyes,
    brows,
    jaw,
    tongue,
    tongueMesh,
    nose,
    legs,
    tail,
    tailRest,
    solids,
    rest: {
      shoulderY: legs[0].shoulder.position.y,
      head: head.position.clone(),
      tonguePosition: tongueMesh.position.clone(),
      tongueScale: tongueMesh.scale.clone(),
    },
    dispose: () => {
      for (const material of Object.values(mats)) material.dispose();
      for (const texture of textures) texture.dispose();
      // Общие сферы не освобождаются: они нужны следующему экземпляру рига
      root.traverse((child) => {
        if (child instanceof THREE.Mesh && child.geometry !== SPHERE_HI && child.geometry !== SPHERE_LO) child.geometry.dispose();
      });
    },
  };
}
