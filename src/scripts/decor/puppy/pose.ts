/**
 * Поза щенка: каналы (углы в радианах, уровни 0…1), которые контроллер считает каждый кадр,
 * и их применение к ригу. Все значения — смещения от позы покоя: нулевая поза — щенок сидит
 * и смотрит на зрителя.
 */
import type { PuppyRig } from './model.ts';

export interface Pose {
  /** Высота над землёй, единицы. */
  lift: number;
  /** Сплющивание (минус) и растяжение (плюс): масштаб вокруг земли, лапы остаются на месте. */
  squash: number;
  /** Наклон корпуса вперёд, рад. */
  lean: number;
  /** Крен корпуса, рад. */
  roll: number;
  /** Вдох, 0…1. */
  breath: number;
  /** Голова: > 0 — поворот к левому боку щенка (вправо на экране), вверх, наклон на его правое плечо. */
  headYaw: number;
  headPitch: number;
  headRoll: number;
  /** Взгляд: добавка к повороту головы в пределах глазного яблока. */
  eyeYaw: number;
  eyePitch: number;
  /** Моргание: 0 — глаза открыты, 1 — закрыты. */
  blink: number;
  /** Уши подняты у основания и развёрнуты к зрителю, 0…1. */
  earLift: number;
  /** Взмах ушами, −1…1: плюс — назад-вверх (подхватило в прыжке), минус — вниз (приземление). */
  earFlop: number;
  browRaise: number;
  /** Пасть открыта, 0…1. */
  jaw: number;
  /** Язык высунут, 0…1. */
  tongue: number;
  /** «Собачье дыхание»: −1…1, фаза вибрации языка. */
  pant: number;
  /** Боковой размах шести звеньев хвоста, рад (от основания к кончику). */
  tail: readonly number[];
  /** Передние лапы (левая, правая): подняты 0…1 и вытянуты вперёд 0…1. */
  pawL: number;
  pawR: number;
  reachL: number;
  reachR: number;
}

export function restPose(): Pose {
  return {
    lift: 0,
    squash: 0,
    lean: 0,
    roll: 0,
    breath: 0,
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    eyeYaw: 0,
    eyePitch: 0,
    blink: 0,
    earLift: 0,
    earFlop: 0,
    browRaise: 0,
    jaw: 0,
    tongue: 0,
    pant: 0,
    tail: [0, 0, 0, 0, 0, 0],
    pawL: 0,
    pawR: 0,
    reachL: 0,
    reachR: 0,
  };
}

/** Угол века (вокруг X): колпак уходит назад в голову — глаз открыт; приходит вперёд — закрыт. */
const LID_OPEN = -1.35;
const LID_CLOSED = 0.32;
/** Открытая пасть, рад. */
const JAW_OPEN = 0.55;
/** Дыхание: расширение груди (x, z) и подъём (y) на полном вдохе. */
const BREATH_X = 0.022;
const BREATH_Y = 0.016;
const BREATH_Z = 0.05;

export function applyPose(rig: PuppyRig, p: Pose): void {
  /* Корень: прыжок и squash-and-stretch вокруг земли */
  rig.root.position.y = p.lift;
  rig.root.scale.set(1 - p.squash * 0.6, 1 + p.squash, 1 - p.squash * 0.4);
  rig.body.rotation.set(p.lean, 0, p.roll);

  /* Дыхание: грудь расширяется и приподнимается; плечи и голова едва идут за ней */
  const b = p.breath;
  rig.breath.scale.set(1 + BREATH_X * b, 1 + BREATH_Y * b, 1 + BREATH_Z * b);
  rig.breath.position.y = 0.36 + 0.012 * b;
  for (const leg of rig.legs) leg.shoulder.position.y = rig.rest.shoulderY + 0.01 * b;
  rig.head.position.y = rig.rest.head.y + 0.006 * b;

  /* Голова и взгляд */
  rig.head.rotation.set(-p.headPitch, p.headYaw, p.headRoll);
  for (const eye of rig.eyes) {
    eye.pupil.rotation.set(-p.eyePitch, p.eyeYaw, 0);
    eye.lid.rotation.x = LID_OPEN + p.blink * (LID_CLOSED - LID_OPEN);
  }

  /* Уши: подъём у основания — назад-вверх и наружу, полотно разворачивается к зрителю */
  for (const ear of rig.ears) {
    ear.pivot.rotation.set(ear.rest.x - 0.24 * p.earLift + 0.45 * p.earFlop, ear.rest.y * (1 - 0.72 * p.earLift), ear.rest.z + ear.side * 0.3 * p.earLift);
  }
  for (const brow of rig.brows) brow.mesh.position.y = brow.rest.y + 0.035 * p.browRaise;

  /* Пасть и язык */
  rig.jaw.rotation.x = JAW_OPEN * p.jaw;
  const t = p.tongue;
  rig.tongue.visible = t > 0.02;
  const rest = rig.rest.tonguePosition;
  const scale = rig.rest.tongueScale;
  rig.tongueMesh.position.set(rest.x, rest.y, rest.z - 0.2 + 0.36 * t);
  rig.tongueMesh.scale.set(scale.x, scale.y * (1 + 0.12 * t), scale.z * (0.35 + 0.65 * t));
  rig.tongue.rotation.x = 0.1 + 0.45 * t + 0.09 * p.pant * t;
  // Язык висит вниз, как ему велит гравитация: наклон головы набок его не наклоняет
  rig.tongue.rotation.z = -p.headRoll * 0.9;

  /* Хвост: каждое звено добавляет свой размах к позе покоя */
  rig.tail.forEach((joint, index) => {
    const restAngle = rig.tailRest[index];
    const swing = p.tail[index] ?? 0;
    if (!restAngle) return;
    joint.rotation.set(restAngle.x + swing * 0.3, restAngle.y + swing, restAngle.z);
  });

  /* Передние лапы: поднятая лапа сложена (локоть согнут), вытянутая тянется вперёд-вниз */
  for (const [index, leg] of rig.legs.entries()) {
    const up = index === 0 ? p.pawL : p.pawR;
    const forward = index === 0 ? p.reachL : p.reachR;
    leg.shoulder.rotation.set(-up * (0.95 - 0.15 * forward), 0, leg.side * up * (0.12 - 0.04 * forward));
    leg.elbow.rotation.x = up * (1.1 - 0.65 * forward);
    leg.paw.rotation.x = -up * (0.45 - 0.25 * forward);
  }
}
