export type MidiChannelSetting = number | 'omni'; // 1..16 or 'omni'

export const MIN_OCTAVE = -2;
export const MAX_OCTAVE = 2;
export const MIN_VOLUME = 0;
export const MAX_VOLUME = 100;

export function clampOctave(octave: number): number {
  return Math.max(MIN_OCTAVE, Math.min(MAX_OCTAVE, Math.round(octave)));
}

export function clampVolume(volume: number): number {
  return Math.max(MIN_VOLUME, Math.min(MAX_VOLUME, Math.round(volume)));
}

export function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function midiNoteToFrequency(midiNote: number, octaveShift = 0): number {
  const shiftedNote = Math.max(0, Math.min(127, midiNote + octaveShift * 12));
  return 440 * Math.pow(2, (shiftedNote - 69) / 12);
}

export function volumePercentToGain(volumePercent: number): number {
  const clamped = clampVolume(volumePercent);
  if (clamped === 0) return 0;
  return Math.pow(clamped / 100, 1.7) * 0.45;
}

export function matchesMidiChannel(
  incomingChannel1Based: number,
  configuredChannel: MidiChannelSetting
): boolean {
  if (configuredChannel === 'omni') return true;
  return incomingChannel1Based === configuredChannel;
}

export function cycleMidiChannel(
  current: MidiChannelSetting,
  direction: 1 | -1
): MidiChannelSetting {
  if (current === 'omni') {
    return direction === 1 ? 1 : 16;
  }
  const next = current + direction;
  if (next > 16) return 'omni';
  if (next < 1) return 'omni';
  return next;
}

export function formatMidiChannel(channel: MidiChannelSetting): string {
  return channel === 'omni' ? 'OMNI' : `CH ${String(channel).padStart(2, '0')}`;
}

export function midiNoteToName(midiNote: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const note = ((midiNote % 12) + 12) % 12;
  const octave = Math.floor(midiNote / 12) - 1;
  return `${names[note]}${octave}`;
}

export interface NsynthTimbreCorner {
  label: string;
  harmonics: number[];
  fmRatio: number;
  fmIndex: number;
  filterCutoffHz: number;
  filterQ: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface NsynthInterpolatedTimbre {
  harmonics: number[];
  fmRatio: number;
  fmIndex: number;
  filterCutoffHz: number;
  filterQ: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  weights: [number, number, number, number]; // Top-Left, Top-Right, Bottom-Left, Bottom-Right
}

/**
 * Bilinear interpolation across 4 NSynth neural-style timbre corners:
 * [0] Top-Left (x=0, y=0)
 * [1] Top-Right (x=1, y=0)
 * [2] Bottom-Left (x=0, y=1)
 * [3] Bottom-Right (x=1, y=1)
 */
export function interpolateNsynthCorners(
  xRaw: number,
  yRaw: number,
  corners: [NsynthTimbreCorner, NsynthTimbreCorner, NsynthTimbreCorner, NsynthTimbreCorner]
): NsynthInterpolatedTimbre {
  const x = clampUnit(xRaw);
  const y = clampUnit(yRaw);

  const wTL = (1 - x) * (1 - y);
  const wTR = x * (1 - y);
  const wBL = (1 - x) * y;
  const wBR = x * y;
  const weights: [number, number, number, number] = [wTL, wTR, wBL, wBR];

  const maxHarmonics = Math.max(...corners.map((c) => c.harmonics.length));
  const harmonics: number[] = [];
  for (let h = 0; h < maxHarmonics; h++) {
    let sum = 0;
    for (let c = 0; c < 4; c++) {
      sum += (corners[c].harmonics[h] ?? 0) * weights[c];
    }
    harmonics.push(sum);
  }

  const blend = (getter: (c: NsynthTimbreCorner) => number) =>
    corners.reduce((acc, c, idx) => acc + getter(c) * weights[idx], 0);

  return {
    harmonics,
    fmRatio: blend((c) => c.fmRatio),
    fmIndex: blend((c) => c.fmIndex),
    filterCutoffHz: blend((c) => c.filterCutoffHz),
    filterQ: blend((c) => c.filterQ),
    attack: blend((c) => c.attack),
    decay: blend((c) => c.decay),
    sustain: blend((c) => c.sustain),
    release: blend((c) => c.release),
    weights,
  };
}

/**
 * Computes Discrete Summation Formula (DSF) sawtooth harmonics used by FunDSP `dsf_saw`.
 * Roughness r in [0.1..0.92] shapes high-frequency rolloff cleanly without aliasing.
 */
export function computeDsfSawHarmonics(roughness: number, numHarmonics = 16): number[] {
  const r = Math.max(0.05, Math.min(0.92, roughness));
  const harmonics: number[] = [];
  for (let k = 1; k <= numHarmonics; k++) {
    harmonics.push(Math.pow(r, k - 1) / Math.sqrt(k));
  }
  return harmonics;
}

/**
 * Generates a West-Coast Buchla/Serge wavefolder transfer curve (awesome-synthesis DSP).
 */
export function computeWavefolderCurve(foldGain: number, samples = 256): Float32Array {
  const curve = new Float32Array(samples);
  const gain = Math.max(1, Math.min(8, foldGain));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.sin(x * Math.PI * 0.5 * gain) * 0.85;
  }
  return curve;
}

export interface Dx7AlgorithmSpec {
  id: number;
  routingLabel: string;
  /** Which operators (1..6) act as final audio carriers */
  carriers: number[];
  /** Pairs of [modulatorOp, targetOp] (1..6) */
  modLinks: Array<[number, number]>;
}

export const DX7_ALGORITHMS: Record<number, Dx7AlgorithmSpec> = {
  1: {
    id: 1,
    routingLabel: '(6→5→4→3) + (2→1)',
    carriers: [1, 3],
    modLinks: [
      [6, 5],
      [5, 4],
      [4, 3],
      [2, 1],
    ],
  },
  5: {
    id: 5,
    routingLabel: '(6→5) + (4→3) + (2→1)',
    carriers: [1, 3, 5],
    modLinks: [
      [6, 5],
      [4, 3],
      [2, 1],
    ],
  },
  16: {
    id: 16,
    routingLabel: '(6→5→4 + 3 + 2) → 1',
    carriers: [1],
    modLinks: [
      [6, 5],
      [5, 4],
      [4, 1],
      [3, 1],
      [2, 1],
    ],
  },
  17: {
    id: 17,
    routingLabel: '(6→5 + 4→3 + 2) → 1',
    carriers: [1],
    modLinks: [
      [6, 5],
      [5, 1],
      [4, 3],
      [3, 1],
      [2, 1],
    ],
  },
  32: {
    id: 32,
    routingLabel: '6+5+4+3+2+1 (Additif)',
    carriers: [1, 2, 3, 4, 5, 6],
    modLinks: [],
  },
};

export function getDx7AlgorithmSpec(algorithmId: number): Dx7AlgorithmSpec {
  return DX7_ALGORITHMS[algorithmId] ?? DX7_ALGORITHMS[5];
}

export const MIN_EFFECT_MIX = 0;
export const MAX_EFFECT_MIX = 100;
export const MIN_DELAY_MS = 80;
export const MAX_DELAY_MS = 800;
export const MIN_DELAY_FEEDBACK = 0;
export const MAX_DELAY_FEEDBACK = 75;

export function clampEffectMix(percent: number): number {
  return Math.max(MIN_EFFECT_MIX, Math.min(MAX_EFFECT_MIX, Math.round(percent)));
}

export function clampDelayMs(ms: number): number {
  return Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_MS, Math.round(ms)));
}

export function clampDelayFeedback(percent: number): number {
  return Math.max(MIN_DELAY_FEEDBACK, Math.min(MAX_DELAY_FEEDBACK, Math.round(percent)));
}

export const MIN_FILTER_CUTOFF_HZ = 180;
export const MAX_FILTER_CUTOFF_HZ = 18000;
export const FILTER_CUTOFF_STEPS = [
  180, 260, 380, 550, 800, 1200, 1800, 2600, 3800, 5500, 8000, 12000, 18000,
] as const;
export const MIN_FILTER_RESONANCE = 0.5;
export const MAX_FILTER_RESONANCE = 18.0;

export type LatencyBufferFrames = 64 | 128 | 256 | 512;
export const LATENCY_BUFFER_OPTIONS: readonly LatencyBufferFrames[] = [64, 128, 256, 512];

export function clampFilterCutoffHz(hz: number): number {
  return Math.max(MIN_FILTER_CUTOFF_HZ, Math.min(MAX_FILTER_CUTOFF_HZ, Math.round(hz)));
}

export function stepFilterCutoffHz(currentHz: number, direction: 1 | -1): number {
  const clamped = clampFilterCutoffHz(currentHz);
  if (direction === 1) {
    const higher = FILTER_CUTOFF_STEPS.find((step) => step > clamped);
    return higher ?? MAX_FILTER_CUTOFF_HZ;
  }
  const lower = [...FILTER_CUTOFF_STEPS].reverse().find((step) => step < clamped);
  return lower ?? MIN_FILTER_CUTOFF_HZ;
}

export function clampFilterResonance(q: number): number {
  const clamped = Math.max(MIN_FILTER_RESONANCE, Math.min(MAX_FILTER_RESONANCE, q));
  return Math.round(clamped * 10) / 10;
}

export function computeAudioLatencyMs(
  bufferFrames: LatencyBufferFrames,
  sampleRate: 44100 | 48000,
  periods = 2
): number {
  return Math.round(((bufferFrames * periods) / sampleRate) * 1000 * 10) / 10;
}

export function cycleBufferFrames(
  current: LatencyBufferFrames,
  direction: 1 | -1
): LatencyBufferFrames {
  const idx = LATENCY_BUFFER_OPTIONS.indexOf(current);
  const safeIdx = idx === -1 ? 1 : idx;
  const nextIdx = Math.max(
    0,
    Math.min(LATENCY_BUFFER_OPTIONS.length - 1, safeIdx + direction)
  );
  return LATENCY_BUFFER_OPTIONS[nextIdx];
}
