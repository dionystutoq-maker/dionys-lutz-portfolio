/**
 * Голос щенка: короткое дружелюбное «тяф-гав» синтезируется Web Audio API на лету — без mp3.
 *
 * Один слог устроен как настоящий лай: голосовые связки → резонансы мордочки → мягкая огибающая.
 *   источник   два чуть расстроенных пилообразных осциллятора (богатый гармониками «голос»);
 *              высота взлетает в начале слога и падает к концу — это делает звук лаем, а не гудком;
 *   связки     тангенс-образная кривая срезает жёсткие верхушки пилы — теплее, без «песка»;
 *   форманты   три параллельных полосовых фильтра (≈0.9, 2.0 и 3.6 кГц) — резонансы короткой
 *              щенячьей мордочки; первая слегка поднимается к концу слога, как при открытой пасти;
 *   придыхание короткий шумовой всплеск на атаке;
 *   тепло      фильтр нижних частот, срез которого опускается к концу слога (4.2 → 2.4 кГц);
 *   огибающая  атака 6 мс, короткое плато, экспоненциальный спад: «тяф» короче и выше,
 *              «гав» длиннее и ниже;
 *   комната    короткий свёрточный отзвук, чтобы синтез не звучал сухим.
 *
 * AudioContext создаётся только внутри обработчика нажатия — так требуют политики автозапуска.
 */

interface Syllable {
  /** Основная высота голоса, Гц. */
  pitch: number;
  /** Длина слога, секунды. */
  duration: number;
  /** Относительная громкость. */
  level: number;
}

/** «тяф» — короче и выше, «гав» — длиннее и ниже. */
const SYLLABLES: readonly Syllable[] = [
  { pitch: 620, duration: 0.1, level: 0.72 },
  { pitch: 500, duration: 0.17, level: 1 },
];
/** Пауза между слогами, секунды. */
const GAP = 0.16;
/** Форманты: частота, добротность, вес. */
const FORMANTS: ReadonlyArray<readonly [number, number, number]> = [
  [900, 5.5, 1],
  [1950, 7, 0.5],
  [3500, 9, 0.2],
];
/** Громкость голоса на выходе. */
const MASTER = 0.55;
/** Доля отзвука в смеси. */
const WET = 0.16;

/**
 * Раскладка «тяф-гав»: момент начала и длина каждого слога. По ней же ходит челюсть щенка
 * (controller.ts), поэтому рот и голос всегда совпадают.
 */
export const BARK_CUES: ReadonlyArray<{ at: number; duration: number }> = (() => {
  const cues: Array<{ at: number; duration: number }> = [];
  let at = 0;
  for (const voice of SYLLABLES) {
    cues.push({ at, duration: voice.duration });
    at += voice.duration + GAP;
  }
  return cues;
})();

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (buffer) return buffer;
  const length = Math.floor(ctx.sampleRate * 0.12);
  buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffers.set(ctx, buffer);
  return buffer;
}

/** Импульс «маленькой комнаты»: стереошум с экспоненциальным затуханием. */
function impulse(ctx: BaseAudioContext): AudioBuffer {
  let buffer = impulseCache.get(ctx);
  if (buffer) return buffer;
  const length = Math.floor(ctx.sampleRate * 0.24);
  buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 5;
  }
  impulseCache.set(ctx, buffer);
  return buffer;
}

function glottalCurve(): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2);
  }
  return curve;
}

/** Один слог лая на шину bus, начало в момент at. Возвращает момент окончания звука. */
function syllable(ctx: BaseAudioContext, bus: AudioNode, at: number, voice: Syllable): number {
  const { pitch, duration, level } = voice;
  const end = at + duration;

  /* Голос: два расстроенных «связочных» осциллятора с контуром высоты */
  const oscA = ctx.createOscillator();
  const oscB = ctx.createOscillator();
  oscA.type = 'sawtooth';
  oscB.type = 'sawtooth';
  oscB.detune.value = 9;
  for (const osc of [oscA, oscB]) {
    osc.frequency.setValueAtTime(pitch * 0.74, at);
    osc.frequency.exponentialRampToValueAtTime(pitch, at + 0.022);
    osc.frequency.setValueAtTime(pitch, at + 0.045);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.6, end);
  }
  const source = ctx.createGain();
  source.gain.value = 0.5;
  oscA.connect(source);
  oscB.connect(source);

  const shaper = ctx.createWaveShaper();
  shaper.curve = glottalCurve();
  shaper.oversample = '2x';
  source.connect(shaper);

  /* Форманты — резонансы мордочки */
  const voiced = ctx.createGain();
  for (const [frequency, q, weight] of FORMANTS) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(frequency, at);
    filter.frequency.linearRampToValueAtTime(frequency * 1.12, end);
    const send = ctx.createGain();
    send.gain.value = weight;
    shaper.connect(filter);
    filter.connect(send);
    send.connect(voiced);
  }
  // Немного прямого голоса — «тело» звука
  const body = ctx.createGain();
  body.gain.value = 0.2;
  shaper.connect(body);
  body.connect(voiced);

  /* Придыхание на атаке */
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(ctx);
  const noiseBand = ctx.createBiquadFilter();
  noiseBand.type = 'bandpass';
  noiseBand.frequency.value = 2200;
  noiseBand.Q.value = 0.9;
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0, at);
  noiseGain.gain.linearRampToValueAtTime(0.55, at + 0.006);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
  noise.connect(noiseBand);
  noiseBand.connect(noiseGain);
  noiseGain.connect(voiced);

  /* Тепло: срез верхов опускается к концу слога; низ срезан, чтобы не гудело */
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.Q.value = 0.7;
  lowpass.frequency.setValueAtTime(4200, at);
  lowpass.frequency.setValueAtTime(4200, at + 0.04);
  lowpass.frequency.exponentialRampToValueAtTime(2300, end);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 160;
  voiced.connect(lowpass);
  lowpass.connect(highpass);

  /* Огибающая: мягкая атака, плато, экспоненциальный спад */
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(level, at + 0.006);
  envelope.gain.setValueAtTime(level, at + 0.03);
  envelope.gain.exponentialRampToValueAtTime(level * 0.14, end);
  envelope.gain.exponentialRampToValueAtTime(0.0005, end + 0.03);
  highpass.connect(envelope);
  envelope.connect(bus);

  oscA.start(at);
  oscB.start(at);
  noise.start(at);
  oscA.stop(end + 0.05);
  oscB.stop(end + 0.05);
  noise.stop(at + 0.08);
  return end + 0.05;
}

/**
 * Выходная цепочка голоса: громкость и отзвук комнаты, подключённая к выходу контекста.
 * Одна и та же для живого звука и для офлайн-рендера в тестах.
 */
export function createVoiceOutput(ctx: BaseAudioContext): GainNode {
  const master = ctx.createGain();
  master.gain.value = MASTER;
  const dry = ctx.createGain();
  dry.gain.value = 1;
  const convolver = ctx.createConvolver();
  convolver.buffer = impulse(ctx);
  const wet = ctx.createGain();
  wet.gain.value = WET;
  master.connect(dry);
  master.connect(convolver);
  convolver.connect(wet);
  dry.connect(ctx.destination);
  wet.connect(ctx.destination);
  return master;
}

/** Планирует «тяф-гав» на любом контексте (живом или OfflineAudioContext). Возвращает момент тишины. */
export function scheduleBark(ctx: BaseAudioContext, out: AudioNode, start: number): number {
  let end = start;
  SYLLABLES.forEach((voice, index) => {
    const cue = BARK_CUES[index];
    if (cue) end = syllable(ctx, out, start + cue.at, voice);
  });
  return end;
}

export class BarkVoice {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  /** Момент последнего лая, секунды: чаще чем раз в 0.22 с не лает. */
  private last = -Infinity;

  /**
   * Играет «тяф-гав» — только из обработчика нажатия. Контекст создаётся здесь же:
   * до первого нажатия браузерный аудиоконтекст вообще не возникает.
   */
  bark(now: number): boolean {
    if (now - this.last < 0.22) return false;
    if (!this.ctx) {
      try {
        const ctx = new AudioContext();
        this.out = createVoiceOutput(ctx);
        this.ctx = ctx;
      } catch {
        return false;
      }
    }
    const ctx = this.ctx;
    const out = this.out;
    if (!out) return false;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    scheduleBark(ctx, out, ctx.currentTime + 0.015);
    this.last = now;
    return true;
  }

  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.out = null;
    if (ctx) ctx.close().catch(() => {});
  }
}
