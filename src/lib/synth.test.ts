import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  DEXED_PATCHES,
  FUNDSP_PATCHES,
  GM_INSTRUMENTS,
  GM_FAMILIES,
  NSYNTH_BANKS,
  SFIZZ_PATCHES,
  SURGE_PATCHES,
  filterInstrumentsByFamily,
  getPageCount,
  getPagedInstruments,
  formatProgramNumber,
} from './gmBank';
import {
  clampDelayFeedback,
  clampDelayMs,
  clampEffectMix,
  clampFilterCutoffHz,
  clampFilterResonance,
  clampOctave,
  clampVolume,
  computeAudioLatencyMs,
  computeDsfSawHarmonics,
  computeWavefolderCurve,
  cycleBufferFrames,
  cycleMidiChannel,
  formatMidiChannel,
  getDx7AlgorithmSpec,
  interpolateNsynthCorners,
  matchesMidiChannel,
  midiNoteToFrequency,
  stepFilterCutoffHz,
  volumePercentToGain,
} from './synthMath';
import {
  DEFAULT_OS_CONFIG,
  generateBootConfigTxt,
  generateAlsaSetupScript,
  generateAllOsFiles,
  generateBuildUsbOsScript,
  generateDownloadPresetsScript,
  generateSynthKioskPy,
  generateSystemdService,
} from './debianOsGenerator';

test('Sound banks include 128 GM, 18 Sfizz, 12 NSynth, 36 Surge, 30 Dexed, and 24 FunDSP presets', () => {
  assert.equal(GM_INSTRUMENTS.length, 128);
  assert.equal(GM_INSTRUMENTS[0].program, 1);
  assert.equal(GM_INSTRUMENTS[127].program, 128);
  assert.equal(SFIZZ_PATCHES.length, 18);
  assert.equal(getPageCount(SFIZZ_PATCHES.length, 6), 3);
  assert.equal(NSYNTH_BANKS.length, 12);
  assert.equal(SURGE_PATCHES.length, 36);
  assert.equal(getPageCount(SURGE_PATCHES.length, 6), 6);
  assert.equal(DEXED_PATCHES.length, 30);
  assert.equal(getPageCount(DEXED_PATCHES.length, 6), 5);
  assert.equal(FUNDSP_PATCHES.length, 24);
  assert.equal(getPageCount(FUNDSP_PATCHES.length, 6), 4);
});

test('Family filtering and pagination return exact 6-button pages', () => {
  const pianos = filterInstrumentsByFamily('piano');
  assert.equal(pianos.length, 8);
  assert.equal(getPageCount(pianos.length, 6), 2);
  assert.equal(getPagedInstruments(pianos, 0, 6).length, 6);
  assert.equal(getPagedInstruments(pianos, 1, 6).length, 2);
  assert.equal(GM_FAMILIES.length, 17);
  assert.equal(formatProgramNumber(5), '005');
});

test('MIDI note frequency respects octave transposition and A4=440Hz', () => {
  assert.ok(Math.abs(midiNoteToFrequency(69, 0) - 440) < 0.001);
  assert.ok(Math.abs(midiNoteToFrequency(69, 1) - 880) < 0.001);
  assert.ok(Math.abs(midiNoteToFrequency(69, -1) - 220) < 0.001);
  assert.equal(clampOctave(5), 2);
  assert.equal(clampOctave(-5), -2);
});

test('NSynth 4-corner bilinear interpolation blends weights accurately', () => {
  const corners = NSYNTH_BANKS[0].corners;
  const topLeft = interpolateNsynthCorners(0, 0, corners);
  assert.deepEqual(topLeft.weights, [1, 0, 0, 0]);
  assert.equal(topLeft.filterCutoffHz, corners[0].filterCutoffHz);

  const bottomRight = interpolateNsynthCorners(1, 1, corners);
  assert.deepEqual(bottomRight.weights, [0, 0, 0, 1]);
  assert.equal(bottomRight.fmRatio, corners[3].fmRatio);

  const center = interpolateNsynthCorners(0.5, 0.5, corners);
  assert.deepEqual(center.weights, [0.25, 0.25, 0.25, 0.25]);
  const expectedAvgCutoff =
    (corners[0].filterCutoffHz +
      corners[1].filterCutoffHz +
      corners[2].filterCutoffHz +
      corners[3].filterCutoffHz) /
    4;
  assert.ok(Math.abs(center.filterCutoffHz - expectedAvgCutoff) < 0.01);
});

test('FunDSP DSF harmonics, wavefolder curve, and Dexed DX7 algorithms compute accurately', () => {
  const dsf = computeDsfSawHarmonics(0.8, 12);
  assert.equal(dsf.length, 12);
  assert.equal(dsf[0], 1);
  assert.ok(dsf[1] < dsf[0] && dsf[11] > 0);

  const curve = computeWavefolderCurve(4.2, 64);
  assert.equal(curve.length, 64);
  assert.ok(Math.max(...curve) <= 0.86);

  const alg5 = getDx7AlgorithmSpec(5);
  assert.deepEqual(alg5.carriers, [1, 3, 5]);
  assert.equal(alg5.modLinks.length, 3);
});

test('Volume, MIDI channel, and Effects clamping helpers work accurately', () => {
  assert.equal(clampVolume(150), 100);
  assert.equal(clampVolume(-10), 0);
  assert.equal(volumePercentToGain(0), 0);
  assert.ok(volumePercentToGain(80) > 0.1);
  assert.equal(clampEffectMix(120), 100);
  assert.equal(clampEffectMix(-5), 0);
  assert.equal(clampDelayMs(20), 80);
  assert.equal(clampDelayMs(1500), 800);
  assert.equal(clampDelayFeedback(95), 75);
  assert.equal(matchesMidiChannel(4, 'omni'), true);
  assert.equal(matchesMidiChannel(4, 4), true);
  assert.equal(matchesMidiChannel(4, 2), false);
  assert.equal(cycleMidiChannel(16, 1), 'omni');
  assert.equal(cycleMidiChannel('omni', 1), 1);
  assert.equal(formatMidiChannel('omni'), 'OMNI');
  assert.equal(formatMidiChannel(3), 'CH 03');

  let cur: number | 'omni' = 'omni';
  const visitedForward: Array<number | 'omni'> = [];
  for (let i = 0; i < 17; i++) {
    visitedForward.push(cur);
    cur = cycleMidiChannel(cur, 1);
  }
  assert.deepEqual(visitedForward, ['omni', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.equal(cur, 'omni');
});

test('Master Filter Cutoff/Resonance and Latency buffer calculations behave accurately', () => {
  assert.equal(clampFilterCutoffHz(50), 180);
  assert.equal(clampFilterCutoffHz(25000), 18000);
  assert.equal(stepFilterCutoffHz(18000, -1), 12000);
  assert.equal(stepFilterCutoffHz(12000, 1), 18000);
  assert.equal(stepFilterCutoffHz(180, -1), 180);
  assert.equal(clampFilterResonance(0.1), 0.5);
  assert.equal(clampFilterResonance(24), 18.0);

  assert.equal(computeAudioLatencyMs(64, 48000), 2.7);
  assert.equal(computeAudioLatencyMs(128, 48000), 5.3);
  assert.equal(computeAudioLatencyMs(256, 48000), 10.7);
  assert.equal(computeAudioLatencyMs(512, 48000), 21.3);
  assert.equal(cycleBufferFrames(128, 1), 256);
  assert.equal(cycleBufferFrames(512, 1), 512);
  assert.equal(cycleBufferFrames(64, -1), 64);
});

test('Debian OS generator emits Audio Injector, Waveshare 5" DSI KMSDRM/fb0, SPI 3.5" fb1, and all engines', () => {
  const configTxt = generateBootConfigTxt(DEFAULT_OS_CONFIG);
  assert.match(configTxt, /dtoverlay=audioinjector-wm8731-audio/);
  assert.match(configTxt, /dtoverlay=vc4-kms-v3d/);
  assert.match(configTxt, /dtoverlay=vc4-kms-dsi-waveshare-panel,5_0_inch/);

  const spiConfigTxt = generateBootConfigTxt({
    ...DEFAULT_OS_CONFIG,
    screenDriver: 'waveshare35a',
    screenRotation: 90,
  });
  assert.match(spiConfigTxt, /dtoverlay=waveshare35a:rotate=90/);

  const alsaScript = generateAlsaSetupScript(DEFAULT_OS_CONFIG);
  assert.match(alsaScript, /Output Mixer HiFi/);
  assert.match(alsaScript, /pcm\.ai_dmix/);
  assert.match(alsaScript, /type dmix/);

  const kioskPy = generateSynthKioskPy(DEFAULT_OS_CONFIG);
  assert.match(kioskPy, /NATIVE_W, NATIVE_H = 800, 480/);
  assert.match(kioskPy, /\("kmsdrm", None\), \("fbcon", "\/dev\/fb0"\)/);
  assert.match(kioskPy, /pygame\.transform\.smoothscale/);
  assert.match(kioskPy, /pygame\.FINGERDOWN/);
  assert.match(kioskPy, /evdev_touch_listener/);
  assert.match(kioskPy, /synth\.cpu-cores", 4/);
  assert.match(kioskPy, /synth\.polyphony", 128/);
  assert.match(kioskPy, /self\.reverb_mix/);
  assert.match(kioskPy, /self\.delay_ms/);
  assert.match(kioskPy, /self\.filter_cutoff/);
  assert.match(kioskPy, /self\.filter_resonance/);
  assert.match(kioskPy, /self\.buffer_frames/);
  assert.match(kioskPy, /SFIZZ_NAMES\s*=/);
  assert.match(kioskPy, /SFIZZ_SPECS\s*=/);
  assert.match(kioskPy, /SURGE_NAMES\s*=/);
  assert.match(kioskPy, /SURGE_SPECS\s*=/);
  assert.match(kioskPy, /DEXED_NAMES\s*=/);
  assert.match(kioskPy, /FUNDSP_NAMES\s*=/);
  assert.match(kioskPy, /def ensure_alsa_dmix\(\):/);
  assert.match(kioskPy, /def _play_sfizz_note\(/);
  assert.match(kioskPy, /def _play_surge_note\(/);
  assert.match(kioskPy, /def _is_virtual_midi_port\(/);
  assert.match(kioskPy, /last_press_ts/);
  assert.match(kioskPy, /state\.view == "engines"/);
  assert.match(kioskPy, /def set_engine\(self, eng: str\):/);
  assert.match(kioskPy, /to_engines/);
  assert.match(kioskPy, /CONFIG/);
  assert.match(kioskPy, /FILTRE/);
  assert.match(kioskPy, /SYNTHÉS/);
  assert.match(kioskPy, /USER_PRESETS_PATH/);
  assert.match(kioskPy, /def save_current_preset\(/);
  assert.match(kioskPy, /def load_user_preset\(/);
  assert.match(kioskPy, /def delete_user_preset\(/);
  assert.match(kioskPy, /def load_external_surge_fxp\(/);
  assert.match(kioskPy, /def load_external_dexed_syx\(/);
  assert.match(kioskPy, /state\.view == "presets"/);
  assert.match(kioskPy, /\+ SAUVER ACTUEL/);
  assert.match(kioskPy, /slider_cut/);
  assert.match(kioskPy, /slider_res/);
  assert.match(kioskPy, /slider_rev/);
  assert.match(kioskPy, /slider_vol/);
  execFileSync('python3', ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
    input: kioskPy,
  });

  const dsiService = generateSystemdService(DEFAULT_OS_CONFIG);
  assert.match(dsiService, /Conflicts=getty@tty1\.service/);
  assert.match(dsiService, /Environment=SDL_VIDEODRIVER=kmsdrm/);
  assert.match(dsiService, /Environment=SDL_TOUCH_MOUSE_EVENTS=0/);
  assert.doesNotMatch(dsiService, /\/dev\/fb1/);

  const spiService = generateSystemdService({
    ...DEFAULT_OS_CONFIG,
    screenDriver: 'waveshare35a',
  });
  assert.match(spiService, /Environment=SDL_FBDEV=\/dev\/fb1/);

  const buildScript = generateBuildUsbOsScript(DEFAULT_OS_CONFIG);
  assert.match(buildScript, /python3-evdev/);
  assert.match(buildScript, /libegl1 libgbm1 libdrm2 libgles2/);
  assert.match(buildScript, /sfizz/);
  assert.match(buildScript, /Timbres_of_Heaven\.sf2/);
  assert.match(buildScript, /SURGE_BUILD_LV2=TRUE/);
  assert.match(buildScript, /surge-presets/);
  assert.match(buildScript, /dexed-sysex/);
  assert.match(buildScript, /open-nsynth-super/);
  assert.match(buildScript, /asb2m10\/dexed/);
  assert.match(buildScript, /fundsp = "0\.20"/);
  assert.match(buildScript, /encoding_rs = "=0\.8\.35"/);
  assert.match(buildScript, /CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback/);
  assert.doesNotMatch(buildScript, /^EOF$/m);
  execFileSync('bash', ['-n'], { input: buildScript });

  const arachnoScript = generateBuildUsbOsScript({
    ...DEFAULT_OS_CONFIG,
    soundfontChoice: 'arachno',
  });
  assert.match(arachnoScript, /Arachno_SoundFont\.sf2/);

  const downloadPresetsScript = generateDownloadPresetsScript(DEFAULT_OS_CONFIG);
  assert.match(downloadPresetsScript, /surge-synthesizer\/surge/);
  assert.match(downloadPresetsScript, /Dexed_cart_1\.0\.zip/);
  assert.match(downloadPresetsScript, /SalamanderGrandPianoV3/);
  execFileSync('bash', ['-n'], { input: downloadPresetsScript });

  const files = generateAllOsFiles(DEFAULT_OS_CONFIG);
  assert.equal(files.length, 6);
});


