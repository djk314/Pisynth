import {
  DEXED_PATCHES,
  DexedPatch,
  FUNDSP_PATCHES,
  FundspPatch,
  GmInstrument,
  NSYNTH_BANKS,
  SFIZZ_PATCHES,
  SfizzPatch,
  SURGE_PATCHES,
  SurgePatch,
  SynthEngineMode,
} from './gmBank';
import {
  LatencyBufferFrames,
  clampDelayFeedback,
  clampDelayMs,
  clampEffectMix,
  clampFilterCutoffHz,
  clampFilterResonance,
  computeDsfSawHarmonics,
  computeWavefolderCurve,
  getDx7AlgorithmSpec,
  interpolateNsynthCorners,
  midiNoteToFrequency,
  volumePercentToGain,
} from './synthMath';

interface ActiveVoice {
  stop: () => void;
}

export interface SynthPlaybackOptions {
  instrument: GmInstrument;
  engineMode: SynthEngineMode;
  octaveShift: number;
  volumePercent: number;
  velocity?: number;
  nsynthX?: number;
  nsynthY?: number;
  nsynthBankId?: string;
  surgePatchId?: string;
  dexedPatchId?: string;
  fundspPatchId?: string;
  sfizzPatchId?: string;
}

class HybridAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private delaySend: GainNode | null = null;
  private delayLeft: DelayNode | null = null;
  private delayRight: DelayNode | null = null;
  private delayFeedbackGain: GainNode | null = null;
  private delayWetGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeVoices = new Map<number, ActiveVoice>();
  private waveCache = new Map<string, PeriodicWave>();
  private reverbMixPercent = 35;
  private delayMixPercent = 20;
  private delayTimeMs = 320;
  private delayFeedbackPercent = 35;
  private masterVolumePercent = 80;
  private filterCutoffHz = 18000;
  private filterResonance = 1.0;
  private latencyBufferFrames: LatencyBufferFrames = 128;

  private getLatencyHint(): AudioContextLatencyCategory | number {
    if (this.latencyBufferFrames <= 64) return 'interactive';
    if (this.latencyBufferFrames <= 128) return 0.006;
    if (this.latencyBufferFrames <= 256) return 'balanced';
    return 'playback';
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: this.getLatencyHint() });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = volumePercentToGain(this.masterVolumePercent);

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.88;

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = (this.reverbMixPercent / 100) * 0.72;

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.createStereoReverbImpulse(this.ctx, 1.5, 2.7);

      // Stereo feedback delay bus (warm tape/analog echo)
      this.delaySend = this.ctx.createGain();
      this.delaySend.gain.value = 1;

      this.delayLeft = this.ctx.createDelay(1.5);
      this.delayRight = this.ctx.createDelay(1.5);
      const delaySec = this.delayTimeMs / 1000;
      this.delayLeft.delayTime.value = delaySec;
      this.delayRight.delayTime.value = Math.min(1.2, delaySec * 1.25);

      const delayTone = this.ctx.createBiquadFilter();
      delayTone.type = 'lowpass';
      delayTone.frequency.value = 3200;

      this.delayFeedbackGain = this.ctx.createGain();
      this.delayFeedbackGain.gain.value = this.delayFeedbackPercent / 100;

      this.delayWetGain = this.ctx.createGain();
      this.delayWetGain.gain.value = (this.delayMixPercent / 100) * 0.58;

      const delayMerger = this.ctx.createChannelMerger(2);

      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'lowpass';
      this.masterFilter.frequency.value = this.filterCutoffHz;
      this.masterFilter.Q.value = this.filterResonance;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -13;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.18;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;

      this.dryBus.connect(this.masterFilter);
      this.reverbSend.connect(this.convolver);
      this.convolver.connect(this.masterFilter);

      // Delay routing: delaySend -> delayLeft & delayRight -> delayTone -> feedback loop & wet output
      this.delaySend.connect(this.delayLeft);
      this.delaySend.connect(this.delayRight);
      this.delayLeft.connect(delayMerger, 0, 0);
      this.delayRight.connect(delayMerger, 0, 1);
      delayMerger.connect(delayTone);
      delayTone.connect(this.delayWetGain);
      this.delayWetGain.connect(this.masterFilter);

      delayTone.connect(this.delayFeedbackGain);
      this.delayFeedbackGain.connect(this.delayLeft);

      this.masterFilter.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createStereoReverbImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.68 + white * 0.32;
        data[i] = lp * env;
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * Karplus-Strong physical plucked string synthesis buffer.
   * Produces realistic guitar, harp, bass, harpsichord, and sitar tones.
   */
  private createKarplusStrongBuffer(
    ctx: AudioContext,
    freq: number,
    durationSec: number,
    damping: number,
    brightness: number
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const totalSamples = Math.floor(sr * durationSec);
    const period = Math.max(2, Math.round(sr / freq));
    const buffer = ctx.createBuffer(1, totalSamples, sr);
    const out = buffer.getChannelData(0);

    const ring = new Float32Array(period);
    let lp = 0;
    for (let i = 0; i < period; i++) {
      const white = Math.random() * 2 - 1;
      lp = lp * (1 - brightness) + white * brightness;
      ring[i] = lp;
    }

    let ptr = 0;
    let prev = ring[period - 1];
    for (let i = 0; i < totalSamples; i++) {
      const cur = ring[ptr];
      out[i] = cur;
      const nextVal = damping * (0.5 * (cur + prev));
      ring[ptr] = nextVal;
      prev = cur;
      ptr = (ptr + 1) % period;
    }
    return buffer;
  }

  public setVolume(volumePercent: number): void {
    this.masterVolumePercent = volumePercent;
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(
      volumePercentToGain(volumePercent),
      this.ctx.currentTime,
      0.015
    );
  }

  public setMasterFilter(opts: { cutoffHz: number; resonance: number }): void {
    this.filterCutoffHz = clampFilterCutoffHz(opts.cutoffHz);
    this.filterResonance = clampFilterResonance(opts.resonance);
    if (!this.ctx || !this.masterFilter) return;
    const now = this.ctx.currentTime;
    this.masterFilter.frequency.setTargetAtTime(this.filterCutoffHz, now, 0.015);
    this.masterFilter.Q.setTargetAtTime(this.filterResonance, now, 0.015);
  }

  public setLatencyBuffer(bufferFrames: LatencyBufferFrames): void {
    if (this.latencyBufferFrames === bufferFrames) return;
    this.latencyBufferFrames = bufferFrames;
    if (this.ctx) {
      this.panic();
      this.waveCache.clear();
      const oldCtx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.dryBus = null;
      this.reverbSend = null;
      this.convolver = null;
      this.delaySend = null;
      this.delayLeft = null;
      this.delayRight = null;
      this.delayFeedbackGain = null;
      this.delayWetGain = null;
      this.masterFilter = null;
      this.compressor = null;
      this.analyser = null;
      this.noiseBuffer = null;
      void oldCtx.close().catch(() => undefined);
    }
  }

  public setEffects(opts: {
    reverbMixPercent: number;
    delayMixPercent: number;
    delayTimeMs: number;
    delayFeedbackPercent: number;
  }): void {
    this.reverbMixPercent = clampEffectMix(opts.reverbMixPercent);
    this.delayMixPercent = clampEffectMix(opts.delayMixPercent);
    this.delayTimeMs = clampDelayMs(opts.delayTimeMs);
    this.delayFeedbackPercent = clampDelayFeedback(opts.delayFeedbackPercent);

    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.reverbSend) {
      this.reverbSend.gain.setTargetAtTime((this.reverbMixPercent / 100) * 0.72, now, 0.02);
    }
    if (this.delayWetGain) {
      this.delayWetGain.gain.setTargetAtTime((this.delayMixPercent / 100) * 0.58, now, 0.02);
    }
    if (this.delayFeedbackGain) {
      this.delayFeedbackGain.gain.setTargetAtTime(this.delayFeedbackPercent / 100, now, 0.02);
    }
    const sec = this.delayTimeMs / 1000;
    if (this.delayLeft) {
      this.delayLeft.delayTime.setTargetAtTime(sec, now, 0.025);
    }
    if (this.delayRight) {
      this.delayRight.delayTime.setTargetAtTime(Math.min(1.2, sec * 1.25), now, 0.025);
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  private getPeriodicWave(ctx: AudioContext, harmonics: number[]): PeriodicWave {
    const key = harmonics.map((h) => h.toFixed(3)).join(',');
    const cached = this.waveCache.get(key);
    if (cached) return cached;

    const real = new Float32Array(harmonics.length + 1);
    const imag = new Float32Array(harmonics.length + 1);
    harmonics.forEach((amp, i) => {
      imag[i + 1] = amp;
    });
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.waveCache.set(key, wave);
    return wave;
  }

  public noteOn(midiNote: number, opts: SynthPlaybackOptions): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.dryBus || !this.reverbSend) return;

    this.noteOff(midiNote);
    this.masterGain.gain.setValueAtTime(volumePercentToGain(opts.volumePercent), ctx.currentTime);

    const now = ctx.currentTime;
    const freq = midiNoteToFrequency(midiNote, opts.octaveShift);
    const velocity = opts.velocity ?? 100;
    const velNorm = Math.max(0.15, Math.min(1, velocity / 127));

    if (opts.engineMode === 'sfizz') {
      const patch =
        SFIZZ_PATCHES.find((p) => p.id === opts.sfizzPatchId) ?? SFIZZ_PATCHES[0];
      this.playSfizzVoice(ctx, midiNote, freq, velNorm, patch, now);
      return;
    }

    if (opts.engineMode === 'surge') {
      const patch =
        SURGE_PATCHES.find((p) => p.id === opts.surgePatchId) ?? SURGE_PATCHES[0];
      this.playSurgeVoice(ctx, midiNote, freq, velNorm, patch, now);
      return;
    }

    if (opts.engineMode === 'dexed') {
      const patch =
        DEXED_PATCHES.find((p) => p.id === opts.dexedPatchId) ?? DEXED_PATCHES[0];
      this.playDexedVoice(ctx, midiNote, freq, velNorm, patch, now);
      return;
    }

    if (opts.engineMode === 'fundsp') {
      const patch =
        FUNDSP_PATCHES.find((p) => p.id === opts.fundspPatchId) ?? FUNDSP_PATCHES[0];
      this.playFundspVoice(ctx, midiNote, freq, velNorm, patch, now);
      return;
    }

    if (opts.engineMode === 'nsynth') {
      const bank =
        NSYNTH_BANKS.find((b) => b.id === opts.nsynthBankId) ?? NSYNTH_BANKS[0];
      const blended = interpolateNsynthCorners(
        opts.nsynthX ?? 0.5,
        opts.nsynthY ?? 0.5,
        bank.corners
      );
      this.playNsynthVoice(ctx, midiNote, freq, velNorm, blended, now);
      return;
    }

    this.playRealisticGmVoice(ctx, midiNote, freq, velNorm, opts.instrument, opts.engineMode, now);
  }

  /**
   * Sfizz SFZ Studio Engine:
   * Emulates multi-velocity SFZ acoustic libraries (Salamander Grand C5, Steinway 162, VPO 3.0)
   * with velocity-mapped harmonic brilliance, stereo string spread, soundboard formant EQ,
   * sympathetic string bloom, Karplus-Strong physical plucking, and mechanical transients.
   */
  private playSfizzVoice(
    ctx: AudioContext,
    midiNote: number,
    freq: number,
    velNorm: number,
    patch: SfizzPatch,
    now: number
  ): void {
    if (!this.dryBus || !this.reverbSend) return;

    // Velocity-mapped harmonic scaling (soft layers warmer, fff layers brighter)
    const velScaledHarmonics = patch.harmonics.map((amp, idx) =>
      idx === 0 ? amp : amp * Math.pow(0.42 + velNorm * 0.65, idx * 0.55)
    );
    const wave = this.getPeriodicWave(ctx, velScaledHarmonics);

    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.Q.setValueAtTime(1.15, now);

    const soundboard = ctx.createBiquadFilter();
    soundboard.type = 'peaking';
    soundboard.frequency.setValueAtTime(patch.soundboardFreqHz, now);
    soundboard.Q.setValueAtTime(1.3, now);
    soundboard.gain.setValueAtTime(patch.soundboardGainDb, now);

    const voiceGain = ctx.createGain();
    const peakGain = velNorm * 0.54;
    const sustainLevel = Math.max(0.004, peakGain * patch.sustain);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + Math.max(0.002, patch.attack));
    voiceGain.gain.exponentialRampToValueAtTime(
      sustainLevel,
      now + Math.max(0.002, patch.attack) + Math.max(0.05, patch.decay)
    );

    const sendGain = ctx.createGain();
    sendGain.gain.value = patch.reverbMix;

    lpFilter.connect(soundboard);
    soundboard.connect(voiceGain);
    voiceGain.connect(this.dryBus);
    voiceGain.connect(sendGain);
    sendGain.connect(this.reverbSend);
    if (this.delaySend) voiceGain.connect(this.delaySend);

    // Filter envelope tailored to instrument family
    const peakCutoff = Math.min(17000, patch.cutoffHz * (0.55 + velNorm * 0.85));
    if (patch.acousticType === 'brass-horn') {
      lpFilter.frequency.setValueAtTime(Math.max(320, patch.cutoffHz * 0.35), now);
      lpFilter.frequency.linearRampToValueAtTime(peakCutoff, now + patch.attack + 0.05);
      lpFilter.frequency.exponentialRampToValueAtTime(
        Math.max(360, patch.cutoffHz * 0.62),
        now + patch.attack + patch.decay + 0.18
      );
    } else {
      lpFilter.frequency.setValueAtTime(peakCutoff, now);
      lpFilter.frequency.exponentialRampToValueAtTime(
        Math.max(240, patch.cutoffHz * 0.36),
        now + patch.attack + patch.decay + 0.14
      );
    }

    const stoppables: AudioScheduledSourceNode[] = [];
    const detunes =
      patch.unisonStrings === 3
        ? [-patch.detuneCents, 0, patch.detuneCents]
        : patch.unisonStrings === 2
          ? [-patch.detuneCents * 0.5, patch.detuneCents * 0.5]
          : [0];
    const pans =
      detunes.length === 3 ? [-0.26, 0, 0.26] : detunes.length === 2 ? [-0.18, 0.18] : [0];

    const isPluckedPhysical =
      patch.acousticType === 'plucked-harp' || patch.acousticType === 'acoustic-bass';
    const hasVibrato =
      patch.acousticType === 'strings-arco' ||
      patch.acousticType === 'solo-cello' ||
      patch.acousticType === 'woodwind' ||
      patch.acousticType === 'concert-choir';

    if (isPluckedPhysical) {
      const ksBuf = this.createKarplusStrongBuffer(
        ctx,
        freq,
        2.6,
        patch.acousticType === 'acoustic-bass' ? 0.996 : 0.994,
        patch.acousticType === 'acoustic-bass' ? 0.45 : 0.68
      );
      const ksSrc = ctx.createBufferSource();
      ksSrc.buffer = ksBuf;
      const ksGain = ctx.createGain();
      ksGain.gain.value = 0.85;
      ksSrc.connect(ksGain);
      ksGain.connect(lpFilter);
      ksSrc.start(now);
      stoppables.push(ksSrc);
    }

    // Optional expressive vibrato LFO
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    if (hasVibrato) {
      lfo = ctx.createOscillator();
      lfo.frequency.setValueAtTime(patch.acousticType === 'concert-choir' ? 4.8 : 5.3, now);
      lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0, now);
      lfoGain.gain.linearRampToValueAtTime(freq * 0.0058, now + 0.26);
      lfo.connect(lfoGain);
      lfo.start(now);
      stoppables.push(lfo);
    }

    detunes.forEach((cents, idx) => {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime(cents, now);
      if (lfoGain && idx === 0) {
        lfoGain.connect(osc.frequency);
      }

      const strGain = ctx.createGain();
      strGain.gain.value = (isPluckedPhysical ? 0.42 : 0.9) / detunes.length;

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(pans[idx] ?? 0, now);
        osc.connect(strGain);
        strGain.connect(panner);
        panner.connect(lpFilter);
      } else {
        osc.connect(strGain);
        strGain.connect(lpFilter);
      }
      osc.start(now);
      stoppables.push(osc);
    });

    // Sympathetic string/body harmonic bloom (octave + soft fifth resonance)
    if (patch.sympatheticResonance > 0.05) {
      const sympOsc = ctx.createOscillator();
      sympOsc.type = 'sine';
      sympOsc.frequency.setValueAtTime(freq * 2, now);
      const sympGain = ctx.createGain();
      sympGain.gain.setValueAtTime(0.0001, now);
      sympGain.gain.linearRampToValueAtTime(
        patch.sympatheticResonance * 0.14 * velNorm,
        now + Math.max(0.02, patch.attack + 0.04)
      );
      sympGain.gain.exponentialRampToValueAtTime(
        0.001,
        now + Math.max(0.2, patch.attack + patch.decay * 1.1)
      );
      sympOsc.connect(sympGain);
      sympGain.connect(soundboard);
      sympOsc.start(now);
      stoppables.push(sympOsc);
    }

    // Physical hammer/rosin/breath mechanical transient
    if (this.noiseBuffer && patch.transientNoise > 0) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(
        patch.acousticType === 'woodwind'
          ? Math.min(3600, freq * 2.8)
          : Math.min(3200, freq * 2.2),
        now
      );
      bp.Q.setValueAtTime(1.5, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(patch.transientNoise * velNorm * 0.45, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(soundboard);
      noise.start(now);
      noise.stop(now + 0.045);
    }

    this.registerVoice(midiNote, ctx, voiceGain, stoppables, patch.release);
  }

  private playSurgeVoice(
    ctx: AudioContext,
    midiNote: number,
    freq: number,
    velNorm: number,
    patch: SurgePatch,
    now: number
  ): void {
    if (!this.dryBus || !this.reverbSend) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(patch.resonance, now);

    const startCutoff = Math.min(18000, patch.cutoffHz + patch.envDepthHz * velNorm);
    const sustainCutoff = Math.max(120, patch.cutoffHz + patch.envDepthHz * 0.25);
    filter.frequency.setValueAtTime(patch.cutoffHz, now);
    filter.frequency.linearRampToValueAtTime(startCutoff, now + Math.max(0.005, patch.attack));
    filter.frequency.exponentialRampToValueAtTime(
      sustainCutoff,
      now + patch.attack + patch.decay
    );

    const voiceGain = ctx.createGain();
    const peakGain = velNorm * 0.44;
    const sustainLevel = Math.max(0.01, peakGain * patch.sustain);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + patch.attack);
    voiceGain.gain.exponentialRampToValueAtTime(sustainLevel, now + patch.attack + patch.decay);

    const sendGain = ctx.createGain();
    sendGain.gain.value = patch.reverbMix;

    filter.connect(voiceGain);
    voiceGain.connect(this.dryBus);
    voiceGain.connect(sendGain);
    sendGain.connect(this.reverbSend);
    if (this.delaySend) voiceGain.connect(this.delaySend);

    const stoppables: AudioScheduledSourceNode[] = [];
    const detunes =
      patch.unisonVoices === 3
        ? [-patch.unisonDetuneCents, 0, patch.unisonDetuneCents]
        : [0];

    detunes.forEach((cents) => {
      const osc = ctx.createOscillator();
      osc.type = patch.waveform;
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime(cents, now);

      const oscGain = ctx.createGain();
      oscGain.gain.value = 1 / detunes.length;
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start(now);
      stoppables.push(osc);
    });

    if (patch.subLevel > 0) {
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(freq * 0.5, now);
      const subGain = ctx.createGain();
      subGain.gain.value = patch.subLevel * 0.65;
      subOsc.connect(subGain);
      subGain.connect(filter);
      subOsc.start(now);
      stoppables.push(subOsc);
    }

    this.registerVoice(midiNote, ctx, voiceGain, stoppables, patch.release);
  }

  /**
   * Dexed 6-Operator DX7 FM Synthesis Engine (Algorithms 1, 5, 16, 17, 32)
   * Features per-operator ADSR envelopes, Op6 feedback harmonic shaping, and LFO vibrato.
   */
  private playDexedVoice(
    ctx: AudioContext,
    midiNote: number,
    freq: number,
    velNorm: number,
    patch: DexedPatch,
    now: number
  ): void {
    if (!this.dryBus || !this.reverbSend) return;

    const spec = getDx7AlgorithmSpec(patch.algorithm);
    const masterVoiceGain = ctx.createGain();
    masterVoiceGain.gain.setValueAtTime(velNorm * 0.42, now);

    const sendGain = ctx.createGain();
    sendGain.gain.value = 0.28;

    masterVoiceGain.connect(this.dryBus);
    masterVoiceGain.connect(sendGain);
    sendGain.connect(this.reverbSend);
    if (this.delaySend) masterVoiceGain.connect(this.delaySend);

    const stoppables: AudioScheduledSourceNode[] = [];
    const opOscs = new Map<number, OscillatorNode>();
    const opEnvs = new Map<number, GainNode>();

    // Optional DX7 LFO vibrato
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    if (patch.lfoDepthCents > 0) {
      lfo = ctx.createOscillator();
      lfo.frequency.setValueAtTime(patch.lfoRateHz, now);
      lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0, now);
      lfoGain.gain.linearRampToValueAtTime(patch.lfoDepthCents, now + 0.28);
      lfo.connect(lfoGain);
      lfo.start(now);
      stoppables.push(lfo);
    }

    // Create all 6 DX7 operators
    patch.operators.forEach((op, idx) => {
      const opNum = idx + 1; // 1..6
      const osc = ctx.createOscillator();
      const opFreq = freq * op.ratio;
      osc.frequency.setValueAtTime(opFreq, now);
      osc.detune.setValueAtTime(op.detuneCents, now);

      // Op6 feedback harmonic synthesis (approximates DX7 self-modulation beta*sin)
      if (opNum === 6 && patch.feedback > 0) {
        const beta = (patch.feedback / 7) * 0.65;
        osc.setPeriodicWave(
          this.getPeriodicWave(ctx, [1, beta * 0.72, beta * 0.42, beta * 0.22, beta * 0.1])
        );
      } else {
        osc.type = 'sine';
      }

      if (lfoGain && spec.carriers.includes(opNum)) {
        lfoGain.connect(osc.detune);
      }

      const envGain = ctx.createGain();
      const isCarrier = spec.carriers.includes(opNum);
      const peakVal = isCarrier
        ? (op.level / Math.max(1, spec.carriers.length)) * 1.15
        : opFreq * op.level * 3.1 * velNorm;

      const sustainVal = Math.max(isCarrier ? 0.0005 : 0.1, peakVal * op.sustain);
      envGain.gain.setValueAtTime(0.0001, now);
      envGain.gain.linearRampToValueAtTime(Math.max(0.0002, peakVal), now + Math.max(0.002, op.attack));
      envGain.gain.exponentialRampToValueAtTime(
        sustainVal,
        now + Math.max(0.002, op.attack) + Math.max(0.02, op.decay)
      );

      osc.connect(envGain);
      opOscs.set(opNum, osc);
      opEnvs.set(opNum, envGain);
    });

    // Wire DX7 algorithm modulator -> target frequency links
    spec.modLinks.forEach(([modOp, targetOp]) => {
      const modEnv = opEnvs.get(modOp);
      const targetOsc = opOscs.get(targetOp);
      if (modEnv && targetOsc) {
        modEnv.connect(targetOsc.frequency);
      }
    });

    // Wire carriers to master output bus
    spec.carriers.forEach((carrierOp) => {
      const cEnv = opEnvs.get(carrierOp);
      if (cEnv) {
        cEnv.connect(masterVoiceGain);
      }
    });

    opOscs.forEach((osc) => {
      osc.start(now);
      stoppables.push(osc);
    });

    const maxRelease = Math.max(...patch.operators.map((o) => o.release));
    this.registerVoice(midiNote, ctx, masterVoiceGain, stoppables, maxRelease);
  }

  /**
   * FunDSP (SamiPerttu/fundsp) + awesome-synthesis DSP Graph Engine:
   * Implements DSF bandlimited sawtooth, 24dB/oct 4-pole Moog ladder with tanh saturation,
   * organ_hz drawbar bank, Karplus-Strong pluck, resonator_hz modal bank, and West-Coast wavefolder.
   */
  private playFundspVoice(
    ctx: AudioContext,
    midiNote: number,
    freq: number,
    velNorm: number,
    patch: FundspPatch,
    now: number
  ): void {
    if (!this.dryBus || !this.reverbSend) return;

    // 4-pole cascaded Moog ladder (two 12dB stages + subtle tanh saturation)
    const moogStage1 = ctx.createBiquadFilter();
    const moogStage2 = ctx.createBiquadFilter();
    moogStage1.type = 'lowpass';
    moogStage2.type = 'lowpass';

    const qScaled = 0.7 + patch.resonance * 9.5;
    moogStage1.Q.setValueAtTime(qScaled * 0.65, now);
    moogStage2.Q.setValueAtTime(qScaled, now);

    const startCutoff = Math.min(16000, patch.cutoffHz * (0.85 + velNorm * 0.95));
    const sustainCutoff = Math.max(160, patch.cutoffHz * 0.45);
    [moogStage1, moogStage2].forEach((stage) => {
      stage.frequency.setValueAtTime(Math.max(140, patch.cutoffHz * 0.4), now);
      stage.frequency.linearRampToValueAtTime(startCutoff, now + Math.max(0.004, patch.attack));
      stage.frequency.exponentialRampToValueAtTime(
        sustainCutoff,
        now + Math.max(0.004, patch.attack) + Math.max(0.04, patch.decay)
      );
    });

    const saturator = ctx.createWaveShaper();
    const satCurve = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      const x = (i * 2) / 127 - 1;
      satCurve[i] = Math.tanh(x * 1.45);
    }
    saturator.curve = satCurve;

    const voiceGain = ctx.createGain();
    const peakGain = velNorm * 0.48;
    const sustainLevel = Math.max(0.005, peakGain * patch.sustain);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + Math.max(0.003, patch.attack));
    voiceGain.gain.exponentialRampToValueAtTime(
      sustainLevel,
      now + Math.max(0.003, patch.attack) + Math.max(0.04, patch.decay)
    );

    const sendGain = ctx.createGain();
    sendGain.gain.value = patch.reverbMix;

    moogStage1.connect(saturator);
    saturator.connect(moogStage2);
    moogStage2.connect(voiceGain);
    voiceGain.connect(this.dryBus);
    voiceGain.connect(sendGain);
    sendGain.connect(this.reverbSend);
    if (this.delaySend) voiceGain.connect(this.delaySend);

    const stoppables: AudioScheduledSourceNode[] = [];

    if (patch.topology === 'karplus-pluck') {
      const buf = this.createKarplusStrongBuffer(ctx, freq, 2.4, 0.994, patch.dsfRoughness);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(moogStage1);
      src.start(now);
      stoppables.push(src);
    } else if (patch.topology === 'organ-drawbar') {
      const organWave = this.getPeriodicWave(ctx, [0.85, 1.0, 0.72, 0.65, 0.42, 0.48, 0.25, 0.3]);
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(organWave);
      osc.frequency.setValueAtTime(freq, now);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq * 0.5, now);
      const subGain = ctx.createGain();
      subGain.gain.value = 0.45;
      osc.connect(moogStage1);
      sub.connect(subGain);
      subGain.connect(moogStage1);
      osc.start(now);
      sub.start(now);
      stoppables.push(osc, sub);
    } else if (patch.topology === 'wavefolder') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const drive = ctx.createGain();
      drive.gain.setValueAtTime(0.95, now);
      drive.gain.exponentialRampToValueAtTime(0.35, now + patch.attack + patch.decay);
      const folder = ctx.createWaveShaper();
      folder.curve = computeWavefolderCurve(patch.foldGain) as Float32Array<ArrayBuffer>;
      osc.connect(drive);
      drive.connect(folder);
      folder.connect(moogStage1);
      osc.start(now);
      stoppables.push(osc);
    } else if (patch.topology === 'resonator-modal') {
      const ratios = [1, 2.756, 3.98, 5.404];
      const amps = [0.65, 0.3, 0.18, 0.1];
      ratios.forEach((r, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * r, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(amps[idx], now);
        g.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.14, patch.decay / (idx + 1)));
        osc.connect(g);
        g.connect(moogStage1);
        osc.start(now);
        stoppables.push(osc);
      });
    } else {
      // FunDSP dsf_saw discrete summation sawtooth + slight stereo detune layer
      const dsfWave = this.getPeriodicWave(ctx, computeDsfSawHarmonics(patch.dsfRoughness, 16));
      [-7, 7].forEach((cents) => {
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(dsfWave);
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.setValueAtTime(cents, now);
        const g = ctx.createGain();
        g.gain.value = 0.5;
        osc.connect(g);
        g.connect(moogStage1);
        osc.start(now);
        stoppables.push(osc);
      });
    }

    this.registerVoice(midiNote, ctx, voiceGain, stoppables, patch.release);
  }

  private playNsynthVoice(
    ctx: AudioContext,
    midiNote: number,
    freq: number,
    velNorm: number,
    blended: ReturnType<typeof interpolateNsynthCorners>,
    now: number
  ): void {
    if (!this.dryBus || !this.reverbSend) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(blended.filterQ, now);
    filter.frequency.setValueAtTime(
      Math.min(16000, blended.filterCutoffHz * (0.75 + velNorm * 0.65)),
      now
    );
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(240, blended.filterCutoffHz * 0.55),
      now + blended.attack + blended.decay + 0.15
    );

    const voiceGain = ctx.createGain();
    const peakGain = velNorm * 0.48;
    const sustainLevel = Math.max(0.01, peakGain * blended.sustain);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + blended.attack);
    voiceGain.gain.exponentialRampToValueAtTime(
      sustainLevel,
      now + blended.attack + blended.decay
    );

    const sendGain = ctx.createGain();
    sendGain.gain.value = 0.34;

    filter.connect(voiceGain);
    voiceGain.connect(this.dryBus);
    voiceGain.connect(sendGain);
    sendGain.connect(this.reverbSend);
    if (this.delaySend) voiceGain.connect(this.delaySend);

    const stoppables: AudioScheduledSourceNode[] = [];

    const waveOsc = ctx.createOscillator();
    waveOsc.setPeriodicWave(this.getPeriodicWave(ctx, blended.harmonics));
    waveOsc.frequency.setValueAtTime(freq, now);
    const waveMix = ctx.createGain();
    waveMix.gain.value = 0.65;
    waveOsc.connect(waveMix);
    waveMix.connect(filter);
    waveOsc.start(now);
    stoppables.push(waveOsc);

    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.setPeriodicWave(this.getPeriodicWave(ctx, blended.harmonics));
    shimmerOsc.frequency.setValueAtTime(freq, now);
    shimmerOsc.detune.setValueAtTime(7, now);
    const shimmerMix = ctx.createGain();
    shimmerMix.gain.value = 0.25;
    shimmerOsc.connect(shimmerMix);
    shimmerMix.connect(filter);
    shimmerOsc.start(now);
    stoppables.push(shimmerOsc);

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modGain = ctx.createGain();
    const fmMix = ctx.createGain();

    carrier.frequency.setValueAtTime(freq, now);
    modulator.frequency.setValueAtTime(freq * blended.fmRatio, now);
    modGain.gain.setValueAtTime(freq * blended.fmIndex, now);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(1, freq * blended.fmIndex * 0.22),
      now + blended.attack + blended.decay
    );
    fmMix.gain.value = 0.38;

    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(fmMix);
    fmMix.connect(filter);

    modulator.start(now);
    carrier.start(now);
    stoppables.push(modulator, carrier);

    this.registerVoice(midiNote, ctx, voiceGain, stoppables, blended.release);
  }

  private playRealisticGmVoice(
    ctx: AudioContext,
    midiNote: number,
    freq: number,
    velNorm: number,
    instrument: GmInstrument,
    engineMode: 'hybrid' | 'pcm' | 'fm',
    now: number
  ): void {
    if (!this.dryBus || !this.reverbSend) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(instrument.filterQ, now);

    // Acoustic body peaking filter for realistic wooden/brass resonance
    const bodyFormant = ctx.createBiquadFilter();
    bodyFormant.type = 'peaking';
    bodyFormant.frequency.setValueAtTime(
      instrument.acousticModel === 'strings'
        ? 460
        : instrument.acousticModel === 'brass'
          ? 920
          : instrument.acousticModel === 'pluck'
            ? 340
            : 600,
      now
    );
    bodyFormant.Q.setValueAtTime(1.4, now);
    bodyFormant.gain.setValueAtTime(
      instrument.acousticModel === 'synth' ? 0 : 4.2,
      now
    );

    const voiceGain = ctx.createGain();
    const peakGain = velNorm * 0.52;
    const sustainLevel = Math.max(0.01, peakGain * instrument.sustain);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + instrument.attack);
    voiceGain.gain.exponentialRampToValueAtTime(
      sustainLevel,
      now + instrument.attack + instrument.decay
    );

    const sendGain = ctx.createGain();
    sendGain.gain.value = instrument.familyId === 'bass' ? 0.1 : 0.28;

    filter.connect(bodyFormant);
    bodyFormant.connect(voiceGain);
    voiceGain.connect(this.dryBus);
    voiceGain.connect(sendGain);
    sendGain.connect(this.reverbSend);
    if (this.delaySend) voiceGain.connect(this.delaySend);

    const stoppables: AudioScheduledSourceNode[] = [];

    // 1) Karplus-Strong physical string model for plucked guitars, basses, harp, sitar, harpsichord
    if (instrument.acousticModel === 'pluck' && engineMode !== 'fm') {
      const ksBuf = this.createKarplusStrongBuffer(
        ctx,
        freq,
        2.2,
        instrument.familyId === 'bass' ? 0.996 : 0.993,
        instrument.familyId === 'guitar' && instrument.program >= 29 ? 0.85 : 0.58
      );
      const ksSrc = ctx.createBufferSource();
      ksSrc.buffer = ksBuf;
      const ksGain = ctx.createGain();
      ksGain.gain.value = 0.95;
      ksSrc.connect(ksGain);
      ksGain.connect(filter);
      ksSrc.start(now);
      stoppables.push(ksSrc);
    }

    // 2) Modal metallic/wood bar synthesis for Celesta, Vibraphone, Marimba, Glockenspiel, Bells
    if (instrument.acousticModel === 'modal' && engineMode !== 'pcm') {
      const ratios = [1, 2.756, 5.404];
      const amps = [0.7, 0.25, 0.09];
      ratios.forEach((ratio, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, now);
        const partialGain = ctx.createGain();
        partialGain.gain.setValueAtTime(amps[idx], now);
        partialGain.gain.exponentialRampToValueAtTime(
          0.001,
          now + Math.max(0.12, instrument.decay / (idx + 1))
        );
        osc.connect(partialGain);
        partialGain.connect(filter);
        osc.start(now);
        stoppables.push(osc);
      });
    }

    // 3) Multi-string Piano physical model (3 detuned strings + bright hammer decay)
    if (instrument.acousticModel === 'piano' && engineMode !== 'fm') {
      const stringDetunes = [-1.8, 0, 2.1];
      stringDetunes.forEach((cents) => {
        const strOsc = ctx.createOscillator();
        strOsc.setPeriodicWave(this.getPeriodicWave(ctx, instrument.harmonics));
        strOsc.frequency.setValueAtTime(freq, now);
        strOsc.detune.setValueAtTime(cents, now);
        const strGain = ctx.createGain();
        strGain.gain.value = 0.34;
        strOsc.connect(strGain);
        strGain.connect(filter);
        strOsc.start(now);
        stoppables.push(strOsc);
      });
    } else if (engineMode === 'pcm' || engineMode === 'hybrid') {
      // General wavetable layer + ensemble/Leslie vibrato where appropriate
      const pcmOsc = ctx.createOscillator();
      pcmOsc.setPeriodicWave(this.getPeriodicWave(ctx, instrument.harmonics));
      pcmOsc.frequency.setValueAtTime(freq, now);

      const pcmMix = ctx.createGain();
      pcmMix.gain.value = instrument.acousticModel === 'pluck' ? 0.25 : 0.72;
      pcmOsc.connect(pcmMix);
      pcmMix.connect(filter);
      pcmOsc.start(now);
      stoppables.push(pcmOsc);

      if (instrument.detuneCents && instrument.detuneCents > 0) {
        const chorusOsc = ctx.createOscillator();
        chorusOsc.setPeriodicWave(this.getPeriodicWave(ctx, instrument.harmonics));
        chorusOsc.frequency.setValueAtTime(freq, now);
        chorusOsc.detune.setValueAtTime(instrument.detuneCents, now);
        const chorusMix = ctx.createGain();
        chorusMix.gain.value = 0.38;
        chorusOsc.connect(chorusMix);
        chorusMix.connect(filter);
        chorusOsc.start(now);
        stoppables.push(chorusOsc);
      }

      // Expressive vibrato / Leslie rotary LFO for bowed strings, reeds, flutes, brass, organs
      if (
        ['strings', 'brass', 'reed', 'pipe', 'organ'].includes(instrument.acousticModel)
      ) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.setValueAtTime(
          instrument.acousticModel === 'organ' ? 5.9 : 5.2,
          now
        );
        const vibratoHz = freq * (instrument.acousticModel === 'organ' ? 0.005 : 0.0065);
        lfoGain.gain.setValueAtTime(0, now);
        lfoGain.gain.linearRampToValueAtTime(vibratoHz, now + 0.24);
        lfo.connect(lfoGain);
        lfoGain.connect(pcmOsc.frequency);
        lfo.start(now);
        stoppables.push(lfo);
      }
    }

    // Dynamic filter envelope (brass swells upward, plucked/piano softens over time)
    if (instrument.acousticModel === 'brass' || instrument.acousticModel === 'reed') {
      filter.frequency.setValueAtTime(Math.max(350, instrument.filterCutoffHz * 0.32), now);
      filter.frequency.linearRampToValueAtTime(
        Math.min(14000, instrument.filterCutoffHz * (0.85 + velNorm * 0.65)),
        now + instrument.attack + 0.05
      );
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(400, instrument.filterCutoffHz * 0.65),
        now + instrument.attack + instrument.decay + 0.2
      );
    } else {
      const peakCutoff = Math.min(16000, instrument.filterCutoffHz * (0.75 + velNorm * 0.75));
      filter.frequency.setValueAtTime(peakCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(220, instrument.filterCutoffHz * 0.38),
        now + instrument.attack + instrument.decay + 0.12
      );
    }

    // FM body layer (used in FM & Hybrid modes)
    if (engineMode === 'fm' || engineMode === 'hybrid') {
      const carrier = ctx.createOscillator();
      const modulator = ctx.createOscillator();
      const modGain = ctx.createGain();
      const fmMix = ctx.createGain();

      carrier.frequency.setValueAtTime(freq, now);
      modulator.frequency.setValueAtTime(freq * instrument.fmRatio, now);
      const modDepth = freq * instrument.fmIndex;
      modGain.gain.setValueAtTime(modDepth, now);
      modGain.gain.exponentialRampToValueAtTime(
        Math.max(1, modDepth * 0.22),
        now + instrument.attack + instrument.decay
      );
      fmMix.gain.value = engineMode === 'hybrid' ? 0.32 : 0.88;

      modulator.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(fmMix);
      fmMix.connect(filter);

      modulator.start(now);
      carrier.start(now);
      stoppables.push(modulator, carrier);
    }

    // Acoustic attack transient burst (hammer felt, plectrum, bow rosin, breath)
    if (this.noiseBuffer && instrument.transientNoise > 0) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(
        instrument.acousticModel === 'piano'
          ? Math.min(2800, freq * 2.5)
          : Math.min(5500, freq * 3),
        now
      );
      bp.Q.setValueAtTime(1.4, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(instrument.transientNoise * velNorm * 0.5, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(filter);
      noise.start(now);
      noise.stop(now + 0.045);
    }

    this.registerVoice(midiNote, ctx, voiceGain, stoppables, instrument.release);
  }

  private registerVoice(
    midiNote: number,
    ctx: AudioContext,
    voiceGain: GainNode,
    stoppables: AudioScheduledSourceNode[],
    releaseSec: number
  ): void {
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const releaseStart = ctx.currentTime;
      voiceGain.gain.cancelScheduledValues(releaseStart);
      voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), releaseStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, releaseStart + releaseSec);
      const stopAt = releaseStart + releaseSec + 0.04;
      stoppables.forEach((src) => {
        try {
          src.stop(stopAt);
        } catch {
          // Ignore already stopped sources
        }
      });
      setTimeout(() => {
        try {
          voiceGain.disconnect();
        } catch {
          // Ignore cleanup errors
        }
      }, (releaseSec + 0.1) * 1000);
    };

    this.activeVoices.set(midiNote, { stop });
  }

  public noteOff(midiNote: number): void {
    const voice = this.activeVoices.get(midiNote);
    if (voice) {
      voice.stop();
      this.activeVoices.delete(midiNote);
    }
  }

  public playPreviewChord(opts: SynthPlaybackOptions): void {
    const chord = [60, 64, 67];
    chord.forEach((note, idx) => {
      setTimeout(() => {
        this.noteOn(note, { ...opts, velocity: 100 });
        setTimeout(() => this.noteOff(note), 460);
      }, idx * 45);
    });
  }

  public panic(): void {
    this.activeVoices.forEach((voice) => voice.stop());
    this.activeVoices.clear();
  }
}

export const audioEngine = new HybridAudioEngine();
