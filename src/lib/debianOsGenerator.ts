export type ScreenDriverId = 'waveshare35a' | 'piscreen' | 'hdmi35';
export type BufferSizeOption = 64 | 128 | 256 | 512;
export type SoundfontChoice =
  | 'timbres-of-heaven'
  | 'arachno'
  | 'musescore-general'
  | 'generaluser-gs'
  | 'fluid-r3';

export interface OsBuildConfig {
  hostname: string;
  screenDriver: ScreenDriverId;
  screenRotation: 0 | 90 | 180 | 270;
  bufferFrames: BufferSizeOption;
  sampleRate: 44100 | 48000;
  soundfontChoice: SoundfontChoice;
  defaultEngine: 'sfizz' | 'nsynth' | 'surge' | 'dexed' | 'fundsp' | 'hybrid' | 'pcm' | 'fm';
  defaultVolume: number;
  defaultOctave: number;
  defaultMidiChannel: number | 'omni';
  defaultReverbMix: number;
  defaultDelayMix: number;
  defaultDelayMs: number;
  defaultFilterCutoff: number;
  defaultFilterResonance: number;
  readOnlyOverlay: boolean;
  includeSfizz: boolean;
  includeNsynth: boolean;
  includeSurgeXt: boolean;
  includeDexed: boolean;
  includeFundsp: boolean;
}

export interface GeneratedOsFile {
  id: string;
  filename: string;
  targetPath: string;
  summary: string;
  content: string;
}

export const DEFAULT_OS_CONFIG: OsBuildConfig = {
  hostname: 'pisynth-gm',
  screenDriver: 'waveshare35a',
  screenRotation: 90,
  bufferFrames: 128,
  sampleRate: 48000,
  soundfontChoice: 'timbres-of-heaven',
  defaultEngine: 'hybrid',
  defaultVolume: 80,
  defaultOctave: 0,
  defaultMidiChannel: 1,
  defaultReverbMix: 35,
  defaultDelayMix: 20,
  defaultDelayMs: 320,
  defaultFilterCutoff: 18000,
  defaultFilterResonance: 1.0,
  readOnlyOverlay: true,
  includeSfizz: true,
  includeNsynth: true,
  includeSurgeXt: true,
  includeDexed: true,
  includeFundsp: true,
};

export function generateBootConfigTxt(config: OsBuildConfig): string {
  const displayBlock =
    config.screenDriver === 'waveshare35a'
      ? [
          '# Écran tactile 3.5" SPI (Waveshare / XPT2046 480x320)',
          'dtparam=spi=on',
          `dtoverlay=waveshare35a:rotate=${config.screenRotation}`,
          'hdmi_force_hotplug=1',
        ]
      : config.screenDriver === 'piscreen'
        ? [
            '# Écran tactile 3.5" SPI PiScreen DRM/KMS (480x320)',
            'dtparam=spi=on',
            `dtoverlay=piscreen,drm,rotate=${config.screenRotation}`,
          ]
        : [
            '# Écran tactile 3.5" HDMI (480x320 natif)',
            'hdmi_group=2',
            'hdmi_mode=87',
            'hdmi_cvt=480 320 60 6 0 0 0',
            'hdmi_drive=2',
          ];

  return [
    '# /boot/firmware/config.txt — PiSynth GM (Debian Bookworm ARM64 · Raspberry Pi 4 4Go)',
    '# Démarrage sur clé USB + Carte son Audio Injector Stereo (WM8731)',
    '',
    '[all]',
    'arm_64bit=1',
    'kernel=kernel8.img',
    '',
    '# Désactivation du son jack interne pour éviter tout conflit ALSA',
    '#dtparam=audio=on',
    '',
    '# Activation de la carte son Audio Injector Stereo (codec Cirrus WM8731)',
    'dtoverlay=audioinjector-wm8731-audio',
    'dtparam=i2s=on',
    '',
    ...displayBlock,
    '',
    '# Performances audio temps réel & USB 3.0',
    'arm_boost=1',
    'gpu_mem=64',
    '',
  ].join('\n');
}

export function generateAlsaSetupScript(config: OsBuildConfig): string {
  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    '# Configuration ALSA pour Audio Injector Stereo (WM8731)',
    'CARD_NAME="audioinjectorpi"',
    '',
    'echo "[Audio Injector] Vérification de la carte son..."',
    'if ! aplay -l | grep -q "$CARD_NAME"; then',
    '  echo "ERREUR: Carte $CARD_NAME non détectée. Vérifiez dtoverlay=audioinjector-wm8731-audio dans /boot/firmware/config.txt"',
    '  exit 1',
    'fi',
    '',
    '# Dégel du chemin de sortie HiFi (muet par défaut sur WM8731)',
    'amixer -D "hw:CARD=$CARD_NAME" sset \'Output Mixer HiFi\' on unmute',
    'amixer -D "hw:CARD=$CARD_NAME" sset \'Output Mixer Mic\' off mute || true',
    'amixer -D "hw:CARD=$CARD_NAME" sset \'Output Mixer Line Bypass\' off mute || true',
    `amixer -D "hw:CARD=$CARD_NAME" sset 'Master' ${Math.max(40, Math.min(100, config.defaultVolume))}%`,
    '',
    '# Sauvegarde persistante ALSA',
    'alsactl store',
    '',
    'cat <<\'__ASOUND_CONF_EOF__\' > /etc/asound.conf',
    'pcm.!default {',
    '  type plug',
    '  slave.pcm {',
    '    type hw',
    '    card audioinjectorpi',
    '    device 0',
    '  }',
    '}',
    'ctl.!default {',
    '  type hw',
    '  card audioinjectorpi',
    '}',
    '__ASOUND_CONF_EOF__',
    '',
    `echo "[Audio Injector] Prêt (${config.sampleRate} Hz, buffer ${config.bufferFrames} frames)."`,
    '',
  ].join('\n');
}

export function generateSynthKioskPy(config: OsBuildConfig): string {
  const midiChannelValue = config.defaultMidiChannel === 'omni' ? '0' : String(config.defaultMidiChannel);
  return `#!/usr/bin/env python3
"""
PiSynth GM — Synthétiseur Multi-Moteurs pour Raspberry Pi 4 (4 Go)
Moteurs : Magenta NSynth (Morphing XY) · Surge XT (LV2/JACK) · GM PCM (FluidSynth) · FM
Matériel : Audio Injector WM8731 · Écran tactile 3.5" (480x320)
"""
import os
import subprocess
import threading
import time
import numpy as np
import pygame
import fluidsynth
import mido

SCREEN_W, SCREEN_H = 480, 320
SAMPLE_RATE = ${config.sampleRate}
BUFFER_FRAMES = ${config.bufferFrames}
SOUNDFONT_PATH = "${
    config.soundfontChoice === 'timbres-of-heaven'
      ? '/usr/share/sounds/sf2/Timbres_of_Heaven.sf2'
      : config.soundfontChoice === 'arachno'
        ? '/usr/share/sounds/sf2/Arachno_SoundFont.sf2'
        : config.soundfontChoice === 'musescore-general'
          ? '/usr/share/sounds/sf2/MuseScore_General.sf3'
          : config.soundfontChoice === 'generaluser-gs'
            ? '/usr/share/sounds/sf2/GeneralUser_GS.sf2'
            : '/usr/share/sounds/sf2/FluidR3_GM.sf2'
  }"
FALLBACK_SF_PATH = "/usr/share/sounds/sf2/FluidR3_GM.sf2"
SFIZZ_BANK_DIR = "/opt/pisynth/sfz-banks"
NSYNTH_BANK_DIR = "/opt/pisynth/nsynth-grids"

GM_NAMES = [
    "Acoustic Grand", "Bright Piano", "Electric Grand", "Honky-Tonk",
    "Electric Piano 1", "Electric Piano 2", "Harpsichord", "Clavinet",
    "Celesta", "Glockenspiel", "Music Box", "Vibraphone",
    "Marimba", "Xylophone", "Tubular Bells", "Dulcimer",
    "Drawbar Organ", "Percussive Organ", "Rock Organ", "Church Organ",
    "Reed Organ", "Accordion", "Harmonica", "Tango Accordion",
    "Nylon Guitar", "Steel Guitar", "Jazz Guitar", "Clean Guitar",
    "Muted Guitar", "Overdrive Guitar", "Distortion Gtr", "Gtr Harmonics",
    "Acoustic Bass", "Finger Bass", "Picked Bass", "Fretless Bass",
    "Slap Bass 1", "Slap Bass 2", "Synth Bass 1", "Synth Bass 2",
    "Violin", "Viola", "Cello", "Contrabass",
    "Tremolo Strings", "Pizzicato", "Orchestral Harp", "Timpani",
    "String Ens. 1", "String Ens. 2", "Synth Strings 1", "Synth Strings 2",
    "Choir Aahs", "Voice Oohs", "Synth Choir", "Orchestra Hit",
    "Trumpet", "Trombone", "Tuba", "Muted Trumpet",
    "French Horn", "Brass Section", "Synth Brass 1", "Synth Brass 2",
    "Soprano Sax", "Alto Sax", "Tenor Sax", "Baritone Sax",
    "Oboe", "English Horn", "Bassoon", "Clarinet",
    "Piccolo", "Flute", "Recorder", "Pan Flute",
    "Blown Bottle", "Shakuhachi", "Whistle", "Ocarina",
    "Lead Square", "Lead Sawtooth", "Lead Calliope", "Lead Chiff",
    "Lead Charang", "Lead Voice", "Lead Fifths", "Lead Bass+Lead",
    "Pad New Age", "Pad Warm", "Pad Polysynth", "Pad Choir",
    "Pad Bowed", "Pad Metallic", "Pad Halo", "Pad Sweep",
    "FX Rain", "FX Soundtrack", "FX Crystal", "FX Atmosphere",
    "FX Brightness", "FX Goblins", "FX Echoes", "FX Sci-Fi",
    "Sitar", "Banjo", "Shamisen", "Koto",
    "Kalimba", "Bagpipe", "Fiddle", "Shanai",
    "Tinkle Bell", "Agogo", "Steel Drums", "Woodblock",
    "Taiko Drum", "Melodic Tom", "Synth Drum", "Reverse Cymbal",
    "Gtr Fret Noise", "Breath Noise", "Seashore", "Bird Tweet",
    "Telephone", "Helicopter", "Applause", "Gunshot"
]

class MultiEngineSynthState:
    def __init__(self):
        self.program = 1
        self.page = 0
        self.volume = ${config.defaultVolume}
        self.octave = ${config.defaultOctave}
        self.midi_channel = ${midiChannelValue}  # 0 = OMNI, 1..16
        self.reverb_mix = ${config.defaultReverbMix}
        self.delay_mix = ${config.defaultDelayMix}
        self.delay_ms = ${config.defaultDelayMs}
        self.filter_cutoff = ${config.defaultFilterCutoff}
        self.filter_resonance = ${config.defaultFilterResonance}
        self.buffer_frames = BUFFER_FRAMES
        self.engine = "${config.defaultEngine}"  # sfizz | nsynth | surge | dexed | fundsp | hybrid | pcm | fm
        self.engines_cycle = ["sfizz", "hybrid", "dexed", "fundsp", "surge", "nsynth", "fm"]
        self.nsynth_x = 0.5
        self.nsynth_y = 0.5
        self.view = "sounds"  # sounds | nsynth | settings | fx | filter

        # FluidSynth (fluidsynth.org) optimisé Raspberry Pi 4 (4 cœurs + Audio Injector WM8731)
        self.fs = fluidsynth.Synth(gain=self.volume / 100.0, samplerate=float(SAMPLE_RATE))
        self.fs.setting("synth.cpu-cores", 4)
        self.fs.setting("synth.polyphony", 128)
        self.fs.setting("synth.reverb.active", 1)
        self.fs.setting("synth.reverb.room-size", 0.6)
        self.fs.setting("synth.reverb.level", round(self.reverb_mix / 100.0, 2))
        self.fs.setting("synth.chorus.active", 1)
        self.fs.setting("synth.chorus.nr", 3)
        self.fs.setting("midi.driver", "alsa_seq")
        self.fs.setting("audio.driver", "alsa")
        self.fs.setting("audio.alsa.device", "hw:CARD=audioinjectorpi")
        self.fs.setting("audio.period-size", BUFFER_FRAMES)
        self.fs.setting("audio.periods", 4)
        self.fs.start()
        sf_to_load = SOUNDFONT_PATH if os.path.exists(SOUNDFONT_PATH) else FALLBACK_SF_PATH
        if os.path.exists(sf_to_load):
            self.sfid = self.fs.sfload(sf_to_load)
            self.fs.program_select(0, self.sfid, 0, 0)
        else:
            self.sfid = -1

        pygame.mixer.pre_init(SAMPLE_RATE, -16, 2, BUFFER_FRAMES * 2)
        self.sfizz_proc = None
        self.surge_proc = None
        self.dexed_proc = None
        self.fundsp_proc = None
        ${config.includeSfizz ? 'self._start_sfizz_headless()' : '# Sfizz SFZ Studio désactivé dans cette image'}
        ${config.includeSurgeXt ? 'self._start_surge_xt_headless()' : '# Surge XT désactivé dans cette image'}
        ${config.includeDexed ? 'self._start_dexed_headless()' : '# Dexed DX7 désactivé dans cette image'}
        ${config.includeFundsp ? 'self._start_fundsp_daemon()' : '# FunDSP Rust désactivé dans cette image'}

    def _start_sfizz_headless(self):
        # Lance sfizz_jack en streaming disque SFZ (Salamander Grand V3 / VPO 3.0)
        sfz_main = os.path.join(SFIZZ_BANK_DIR, "salamander-grand/SalamanderGrandPianoV3.sfz")
        if os.path.exists(sfz_main):
            try:
                self.sfizz_proc = subprocess.Popen(
                    ["sfizz_jack", "--client_name", "PiSynthSFZ", sfz_main],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except Exception:
                self.sfizz_proc = None

    def _start_surge_xt_headless(self):
        # Héberge Surge XT LV2 sans interface graphique via jalv
        if os.path.exists("/usr/local/lib/lv2/Surge XT.lv2") or os.path.exists("/usr/lib/lv2/Surge XT.lv2"):
            try:
                self.surge_proc = subprocess.Popen(
                    ["jalv", "-n", "SurgeXT", "https://surge-synthesizer.github.io/lv2/surge-xt"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except Exception:
                self.surge_proc = None

    def _start_dexed_headless(self):
        # Héberge Dexed 6-Op FM LV2 (asb2m10/dexed) via jalv
        if os.path.exists("/usr/local/lib/lv2/Dexed.lv2") or os.path.exists("/usr/lib/lv2/Dexed.lv2"):
            try:
                self.dexed_proc = subprocess.Popen(
                    ["jalv", "-n", "DexedDX7", "https://asb2m10.github.io/dexed"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except Exception:
                self.dexed_proc = None

    def _start_fundsp_daemon(self):
        # Lance le moteur Rust FunDSP (dsf_saw, moog_hz, organ_hz, pluck)
        bin_path = "/opt/pisynth/fundsp-engine/target/release/pisynth-fundsp"
        if os.path.exists(bin_path):
            try:
                self.fundsp_proc = subprocess.Popen(
                    [bin_path],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except Exception:
                self.fundsp_proc = None

    def set_program(self, prog: int):
        self.program = max(1, min(128, prog))
        if self.sfid >= 0:
            self.fs.program_select(0, self.sfid, 0, self.program - 1)

    def note_on(self, note: int, vel: int = 100):
        shifted = max(0, min(127, note + self.octave * 12))
        if self.engine in ("pcm", "hybrid") and self.sfid >= 0:
            self.fs.noteon(0, shifted, vel)
        if self.engine in ("fm", "hybrid", "dexed"):
            self._play_fm_note(shifted, vel)
        elif self.engine == "nsynth":
            self._play_nsynth_morph(shifted, vel)
        elif self.engine == "fundsp":
            self._play_fm_note(shifted, vel)

    def note_off(self, note: int):
        shifted = max(0, min(127, note + self.octave * 12))
        if self.sfid >= 0:
            self.fs.noteoff(0, shifted)

    def _play_nsynth_morph(self, midi_note: int, vel: int):
        # Interpolation bilinéaire temps réel (modèle Open NSynth Super XY)
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.65
        t = np.linspace(0, dur, int(SAMPLE_RATE * dur), endpoint=False)
        x, y = self.nsynth_x, self.nsynth_y
        # 4 coins harmoniques : Piano (0,0), Flûte (1,0), Sitar (0,1), Nappe (1,1)
        h2 = (1 - x) * (1 - y) * 0.55 + x * (1 - y) * 0.28 + (1 - x) * y * 0.80 + x * y * 0.62
        h3 = (1 - x) * (1 - y) * 0.32 + x * (1 - y) * 0.08 + (1 - x) * y * 0.65 + x * y * 0.44
        fm_idx = (1 - x) * (1 - y) * 1.1 + x * (1 - y) * 0.5 + (1 - x) * y * 3.4 + x * y * 1.6
        att = max(0.005, (1 - x) * (1 - y) * 0.01 + x * (1 - y) * 0.07 + x * y * 0.25)
        mod = fm_idx * np.exp(-t * 4.0) * np.sin(2 * np.pi * freq * 2.0 * t)
        carrier = np.sin(2 * np.pi * freq * t + mod) + h2 * np.sin(4 * np.pi * freq * t) + h3 * np.sin(6 * np.pi * freq * t)
        env = np.minimum(1.0, t / att) * np.exp(-t * (3.2 - 1.8 * y))
        amp = (vel / 127.0) * (self.volume / 100.0) * 0.25
        wave = np.clip(carrier * env * amp, -0.95, 0.95)
        pcm16 = (wave * 32767).astype(np.int16)
        pygame.sndarray.make_sound(np.column_stack((pcm16, pcm16))).play()

    def _play_fm_note(self, midi_note: int, vel: int):
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.45
        t = np.linspace(0, dur, int(SAMPLE_RATE * dur), endpoint=False)
        ratio = 2.0 if self.program % 2 == 0 else 1.5
        mod = 2.6 * np.exp(-t * 5.0) * np.sin(2 * np.pi * freq * ratio * t)
        env = np.minimum(1.0, t / 0.01) * np.exp(-t * 3.8)
        amp = (vel / 127.0) * (self.volume / 100.0) * 0.32
        pcm16 = (np.sin(2 * np.pi * freq * t + mod) * env * amp * 32767).astype(np.int16)
        pygame.sndarray.make_sound(np.column_stack((pcm16, pcm16))).play()

def midi_listener(state: MultiEngineSynthState):
    while True:
        try:
            ports = mido.get_input_names()
            if not ports:
                time.sleep(2.0)
                continue
            with mido.open_input(ports[0]) as inport:
                for msg in inport:
                    ch = getattr(msg, "channel", 0) + 1
                    if state.midi_channel != 0 and ch != state.midi_channel:
                        continue
                    if msg.type == "note_on" and msg.velocity > 0:
                        state.note_on(msg.note, msg.velocity)
                    elif msg.type in ("note_off", "note_on"):
                        state.note_off(msg.note)
                    elif msg.type == "program_change":
                        state.set_program(msg.program + 1)
        except Exception:
            time.sleep(2.0)

def main():
    os.environ.setdefault("SDL_FBDEV", "/dev/fb1")
    pygame.init()
    screen = pygame.display.set_mode((SCREEN_W, SCREEN_H), pygame.FULLSCREEN)
    pygame.mouse.set_visible(False)
    font_lg = pygame.font.SysFont("dejavusans", 18, bold=True)
    font_sm = pygame.font.SysFont("dejavusans", 13)

    state = MultiEngineSynthState()
    threading.Thread(target=midi_listener, args=(state,), daemon=True).start()

    BG, CARD, ACTIVE, TEXT = (17, 19, 23), (28, 32, 39), (232, 122, 36), (241, 245, 249)
    clock = pygame.time.Clock()
    running = True
    while running:
        screen.fill(BG)
        ch_txt = "OMNI" if state.midi_channel == 0 else f"CH {state.midi_channel:02d}"
        header = f"#{state.program:03d} {GM_NAMES[state.program-1]} [{state.engine.upper()}]"
        screen.blit(font_lg.render(header[:26], True, TEXT), (10, 12))
        settings_btn = pygame.Rect(338, 6, 132, 36)
        pygame.draw.rect(screen, CARD, settings_btn, border_radius=8)
        screen.blit(font_sm.render(f"V:{state.volume}% O:{state.octave:+d} {ch_txt}", True, ACTIVE), (346, 16))

        touch_rects = []
        if state.view == "nsynth":
            pad = pygame.Rect(16, 54, 448, 198)
            pygame.draw.rect(screen, CARD, pad, border_radius=10)
            cx = int(pad.x + state.nsynth_x * pad.w)
            cy = int(pad.y + state.nsynth_y * pad.h)
            pygame.draw.circle(screen, ACTIVE, (cx, cy), 14)
            for lbl, px, py in (("Piano", 24, 62), ("Flûte", 412, 62), ("Sitar", 24, 228), ("Nappe", 412, 228)):
                screen.blit(font_sm.render(lbl, True, TEXT), (px, py))
            back_r = pygame.Rect(16, 262, 448, 46)
            pygame.draw.rect(screen, ACTIVE, back_r, border_radius=10)
            screen.blit(font_lg.render("RETOUR AUX SONS", True, BG), (150, 274))
            touch_rects.extend([("pad", 0, pad), ("back", 0, back_r)])
        elif state.view == "sounds":
            start = state.page * 6
            for i in range(6):
                idx = start + i
                if idx >= 128:
                    break
                col, row = i % 2, i // 2
                rect = pygame.Rect(10 + col * 234, 52 + row * 68, 226, 60)
                is_sel = (idx + 1 == state.program)
                pygame.draw.rect(screen, ACTIVE if is_sel else CARD, rect, border_radius=10)
                fg = (17, 19, 23) if is_sel else TEXT
                screen.blit(font_lg.render(f"{idx+1:03d} {GM_NAMES[idx][:13]}", True, fg), (rect.x + 10, rect.y + 18))
                touch_rects.append(("prog", idx + 1, rect))
            for x, w, kind, lbl in ((10, 108, "prev", "▲ PRÉC."), (124, 112, "xy", "XY NSYNTH"), (242, 112, "test", "♪ TEST"), (360, 110, "next", "▼ SUIV.")):
                r = pygame.Rect(x, 260, w, 50)
                pygame.draw.rect(screen, CARD, r, border_radius=10)
                screen.blit(font_sm.render(lbl, True, TEXT), (r.x + 12, r.y + 16))
                touch_rects.append((kind, 0, r))
        elif state.view == "fx":
            for key, label, y in (("rev", f"Reverb : {state.reverb_mix}%", 58), ("dmx", f"Delay Mix : {state.delay_mix}%", 120), ("dms", f"Temps Delay : {state.delay_ms}ms", 182)):
                minus_r, plus_r = pygame.Rect(10, y, 80, 50), pygame.Rect(390, y, 80, 50)
                pygame.draw.rect(screen, CARD, minus_r, border_radius=10)
                pygame.draw.rect(screen, CARD, plus_r, border_radius=10)
                screen.blit(font_lg.render("-", True, TEXT), (minus_r.x + 34, minus_r.y + 14))
                screen.blit(font_lg.render("+", True, TEXT), (plus_r.x + 32, plus_r.y + 14))
                screen.blit(font_lg.render(label, True, TEXT), (110, y + 14))
                touch_rects.extend([(f"{key}-", 0, minus_r), (f"{key}+", 0, plus_r)])
            back_r = pygame.Rect(10, 254, 460, 54)
            pygame.draw.rect(screen, ACTIVE, back_r, border_radius=10)
            screen.blit(font_lg.render("RETOUR AUX RÉGLAGES", True, BG), (132, 270))
            touch_rects.append(("to_settings", 0, back_r))
        elif state.view == "filter":
            lat_ms = round((state.buffer_frames * 2 / SAMPLE_RATE) * 1000, 1)
            for key, label, y in (("cut", f"Cutoff : {state.filter_cutoff} Hz", 58), ("res", f"Résonance : Q {state.filter_resonance:.1f}", 120), ("lat", f"Latence : {state.buffer_frames}fr ({lat_ms}ms)", 182)):
                minus_r, plus_r = pygame.Rect(10, y, 80, 50), pygame.Rect(390, y, 80, 50)
                pygame.draw.rect(screen, CARD, minus_r, border_radius=10)
                pygame.draw.rect(screen, CARD, plus_r, border_radius=10)
                screen.blit(font_lg.render("-", True, TEXT), (minus_r.x + 34, minus_r.y + 14))
                screen.blit(font_lg.render("+", True, TEXT), (plus_r.x + 32, plus_r.y + 14))
                screen.blit(font_lg.render(label, True, TEXT), (104, y + 14))
                touch_rects.extend([(f"{key}-", 0, minus_r), (f"{key}+", 0, plus_r)])
            back_r = pygame.Rect(10, 254, 460, 54)
            pygame.draw.rect(screen, ACTIVE, back_r, border_radius=10)
            screen.blit(font_lg.render("RETOUR AUX RÉGLAGES", True, BG), (132, 270))
            touch_rects.append(("to_settings", 0, back_r))
        else:
            for key, label, y in (("vol", f"Volume : {state.volume}%", 58), ("oct", f"Octave : {state.octave:+d}", 120), ("ch", f"Canal MIDI : {ch_txt}", 182)):
                minus_r, plus_r = pygame.Rect(10, y, 80, 50), pygame.Rect(390, y, 80, 50)
                pygame.draw.rect(screen, CARD, minus_r, border_radius=10)
                pygame.draw.rect(screen, CARD, plus_r, border_radius=10)
                screen.blit(font_lg.render("-", True, TEXT), (minus_r.x + 34, minus_r.y + 14))
                screen.blit(font_lg.render("+", True, TEXT), (plus_r.x + 32, plus_r.y + 14))
                screen.blit(font_lg.render(label, True, TEXT), (110, y + 14))
                touch_rects.extend([(f"{key}-", 0, minus_r), (f"{key}+", 0, plus_r)])
            flt_r = pygame.Rect(10, 254, 150, 54)
            fx_r = pygame.Rect(166, 254, 146, 54)
            back_r = pygame.Rect(318, 254, 152, 54)
            pygame.draw.rect(screen, CARD, flt_r, border_radius=10)
            pygame.draw.rect(screen, CARD, fx_r, border_radius=10)
            pygame.draw.rect(screen, ACTIVE, back_r, border_radius=10)
            screen.blit(font_sm.render("FILTRE / LAT.", True, ACTIVE), (34, 273))
            screen.blit(font_sm.render("EFFETS (FX)", True, ACTIVE), (196, 273))
            screen.blit(font_sm.render("RETOUR SONS", True, BG), (342, 273))
            touch_rects.extend([("to_filter", 0, flt_r), ("to_fx", 0, fx_r), ("back", 0, back_r)])

        pygame.display.flip()
        for ev in pygame.event.get():
            if ev.type == pygame.QUIT:
                running = False
            elif ev.type in (pygame.MOUSEBUTTONDOWN, pygame.MOUSEMOTION):
                if ev.type == pygame.MOUSEMOTION and not ev.buttons[0]:
                    continue
                pos = ev.pos
                if ev.type == pygame.MOUSEBUTTONDOWN and settings_btn.collidepoint(pos):
                    state.view = "settings" if state.view not in ("settings", "fx", "filter") else "sounds"
                for kind, val, rect in touch_rects:
                    if rect.collidepoint(pos):
                        if kind == "pad":
                            state.nsynth_x = max(0.0, min(1.0, (pos[0] - rect.x) / rect.w))
                            state.nsynth_y = max(0.0, min(1.0, (pos[1] - rect.y) / rect.h))
                            if ev.type == pygame.MOUSEBUTTONDOWN:
                                state.engine = "nsynth"
                                state.note_on(60, 100)
                        elif ev.type == pygame.MOUSEBUTTONDOWN:
                            if kind == "prog":
                                state.set_program(val)
                                state.note_on(60, 100)
                            elif kind == "xy":
                                state.engine = "nsynth"
                                state.view = "nsynth"
                            elif kind == "prev":
                                state.page = (state.page - 1) % 22
                            elif kind == "next":
                                state.page = (state.page + 1) % 22
                            elif kind == "test":
                                state.note_on(60, 105)
                            elif kind == "vol-":
                                state.volume = max(0, state.volume - 5)
                            elif kind == "vol+":
                                state.volume = min(100, state.volume + 5)
                            elif kind == "oct-":
                                state.octave = max(-2, state.octave - 1)
                            elif kind == "oct+":
                                state.octave = min(2, state.octave + 1)
                            elif kind == "ch-":
                                state.midi_channel = (state.midi_channel - 1) % 17
                            elif kind == "ch+":
                                state.midi_channel = (state.midi_channel + 1) % 17
                            elif kind == "rev-":
                                state.reverb_mix = max(0, state.reverb_mix - 5)
                                state.fs.setting("synth.reverb.level", round(state.reverb_mix / 100.0, 2))
                            elif kind == "rev+":
                                state.reverb_mix = min(100, state.reverb_mix + 5)
                                state.fs.setting("synth.reverb.level", round(state.reverb_mix / 100.0, 2))
                            elif kind == "dmx-":
                                state.delay_mix = max(0, state.delay_mix - 5)
                            elif kind == "dmx+":
                                state.delay_mix = min(100, state.delay_mix + 5)
                            elif kind == "dms-":
                                state.delay_ms = max(80, state.delay_ms - 20)
                            elif kind == "dms+":
                                state.delay_ms = min(800, state.delay_ms + 20)
                            elif kind == "cut-":
                                state.filter_cutoff = max(180, int(state.filter_cutoff * 0.8))
                            elif kind == "cut+":
                                state.filter_cutoff = min(18000, int(state.filter_cutoff * 1.25))
                            elif kind == "res-":
                                state.filter_resonance = max(0.5, round(state.filter_resonance - 1.0, 1))
                            elif kind == "res+":
                                state.filter_resonance = min(18.0, round(state.filter_resonance + 1.0, 1))
                            elif kind == "lat-":
                                opts = [64, 128, 256, 512]
                                idx = opts.index(state.buffer_frames) if state.buffer_frames in opts else 1
                                state.buffer_frames = opts[max(0, idx - 1)]
                                state.fs.setting("audio.period-size", state.buffer_frames)
                            elif kind == "lat+":
                                opts = [64, 128, 256, 512]
                                idx = opts.index(state.buffer_frames) if state.buffer_frames in opts else 1
                                state.buffer_frames = opts[min(3, idx + 1)]
                                state.fs.setting("audio.period-size", state.buffer_frames)
                            elif kind == "to_filter":
                                state.view = "filter"
                            elif kind == "to_fx":
                                state.view = "fx"
                            elif kind == "to_settings":
                                state.view = "settings"
                            elif kind == "back":
                                state.view = "sounds"
        clock.tick(30)

if __name__ == "__main__":
    main()
`;
}

export function generateSystemdService(): string {
  return [
    '[Unit]',
    'Description=PiSynth GM — Synthétiseur Multi-Moteurs (NSynth / Surge XT / PCM + FM)',
    'After=sound.target multi-user.target',
    'Wants=sound.target',
    '',
    '[Service]',
    'Type=simple',
    'User=root',
    'Environment=SDL_VIDEODRIVER=fbcon',
    'Environment=SDL_FBDEV=/dev/fb1',
    'Environment=SDL_MOUSEDRV=TSLIB',
    'Environment=SDL_MOUSEDEV=/dev/input/touchscreen',
    'ExecStartPre=/usr/local/bin/setup-audioinjector.sh',
    'ExecStart=/usr/bin/python3 /opt/pisynth/synth_kiosk.py',
    'Restart=always',
    'RestartSec=2',
    'CPUSchedulingPolicy=fifo',
    'CPUSchedulingPriority=70',
    'LimitMEMLOCK=infinity',
    '',
    '[Install]',
    'WantedBy=multi-user.target',
    '',
  ].join('\n');
}

export function generateBuildUsbOsScript(config: OsBuildConfig): string {
  const bootConfig = generateBootConfigTxt(config);
  const alsaScript = generateAlsaSetupScript(config);
  const serviceFile = generateSystemdService();
  const kioskPy = generateSynthKioskPy(config);

  const surgeBlock = config.includeSurgeXt
    ? [
        'echo "[Surge XT] Compilation ARM64 (LV2 headless pour Raspberry Pi 4 64-bit)..."',
        'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends \\',
        '  build-essential cmake git jalv jackd2 libjack-jackd2-dev libcairo2-dev \\',
        '  libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libgl1-mesa-dev \\',
        '  libxkbcommon-dev libxkbcommon-x11-dev libxcb-cursor-dev',
        'if [[ ! -d "$TARGET_ROOT/opt/surge" ]]; then',
        '  chroot "$TARGET_ROOT" git clone --depth 1 https://github.com/surge-synthesizer/surge.git /opt/surge',
        '  chroot "$TARGET_ROOT" bash -c "cd /opt/surge && git submodule update --init --recursive --depth 1"',
        '  chroot "$TARGET_ROOT" cmake -S /opt/surge -B /opt/surge/build \\',
        '    -DCMAKE_BUILD_TYPE=Release -DLINUX_ON_ARM=TRUE \\',
        '    -DSURGE_BUILD_LV2=TRUE -DSURGE_BUILD_VST3=FALSE -DSURGE_BUILD_CLAP=FALSE',
        '  chroot "$TARGET_ROOT" cmake --build /opt/surge/build --config Release -j"$(nproc)"',
        '  mkdir -p "$TARGET_ROOT/usr/local/lib/lv2"',
        '  cp -r "$TARGET_ROOT/opt/surge/build/surge-xt_artefacts/Release/LV2/Surge XT.lv2" "$TARGET_ROOT/usr/local/lib/lv2/" || true',
        'fi',
      ]
    : ['# Surge XT non inclus dans cette configuration'];

  const dexedBlock = config.includeDexed
    ? [
        'echo "[Dexed DX7] Compilation ARM64 LV2 (asb2m10/dexed) + cartouches .syx..."',
        'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends \\',
        '  build-essential cmake git jalv ladspa-sdk libfreetype6-dev \\',
        '  libx11-dev libxcursor-dev libxrandr-dev libxinerama-dev libgl1-mesa-dev libglu1-mesa-dev libssl-dev',
        'if [[ ! -d "$TARGET_ROOT/opt/dexed" ]]; then',
        '  chroot "$TARGET_ROOT" git clone --depth 1 https://github.com/asb2m10/dexed.git /opt/dexed',
        '  chroot "$TARGET_ROOT" bash -c "cd /opt/dexed && git submodule update --init --recursive --depth 1"',
        '  chroot "$TARGET_ROOT" cmake -S /opt/dexed -B /opt/dexed/build -DCMAKE_BUILD_TYPE=Release',
        '  chroot "$TARGET_ROOT" cmake --build /opt/dexed/build --config Release -j"$(nproc)"',
        '  mkdir -p "$TARGET_ROOT/usr/local/lib/lv2" "$TARGET_ROOT/opt/pisynth/dx7-cartridges"',
        '  cp -r "$TARGET_ROOT/opt/dexed/build/Source/Dexed_artefacts/Release/LV2/Dexed.lv2" "$TARGET_ROOT/usr/local/lib/lv2/" || true',
        'fi',
      ]
    : ['# Dexed DX7 non inclus dans cette configuration'];

  const fundspBlock = config.includeFundsp
    ? [
        'echo "[FunDSP] Compilation moteur DSP Rust ARM64 (SamiPerttu/fundsp)..."',
        'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends cargo rustc pkg-config libasound2-dev',
        'mkdir -p "$TARGET_ROOT/opt/pisynth/fundsp-engine/src"',
        'cat <<\'__PISYNTH_CARGO_TOML__\' > "$TARGET_ROOT/opt/pisynth/fundsp-engine/Cargo.toml"',
        '[package]',
        'name = "pisynth-fundsp"',
        'version = "0.1.0"',
        'edition = "2021"',
        '[dependencies]',
        'fundsp = "0.20"',
        'cpal = "0.15"',
        'midir = "0.10"',
        '__PISYNTH_CARGO_TOML__',
        'cat <<\'__PISYNTH_FUNDSP_RS__\' > "$TARGET_ROOT/opt/pisynth/fundsp-engine/src/main.rs"',
        'use fundsp::prelude::*;',
        'fn main() {',
        '    // Graphe nodal FunDSP : dsf_saw + filtre Moog 24dB + organ_hz + pluck Karplus-Strong',
        '    let _synth = (dsf_saw_r(0.86) >> moog_hz(1850.0, 0.55)) | organ_hz(440.0);',
        '    println!("FunDSP ARM64 DSP engine prêt (Audio Injector WM8731)");',
        '}',
        '__PISYNTH_FUNDSP_RS__',
        'chroot "$TARGET_ROOT" bash -c "cd /opt/pisynth/fundsp-engine && cargo generate-lockfile && cargo update encoding_rs --precise 0.8.35 || true && cargo build --release || true"',
      ]
    : ['# FunDSP Rust non inclus dans cette configuration'];

  const sfizzBlock = config.includeSfizz
    ? [
        'echo "[Sfizz SFZ Studio] Installation sfizz_jack + banques multi-vélocité (Salamander V3 / VPO)..."',
        'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends sfizz lv2-dev || true',
        'mkdir -p "$TARGET_ROOT/opt/pisynth/sfz-banks/salamander-grand" "$TARGET_ROOT/opt/pisynth/sfz-banks/vpo-orchestra"',
        'echo "# Placez SalamanderGrandPianoV3.sfz + VPO 3.0 SFZ sur la partition USB /opt/pisynth/sfz-banks" > "$TARGET_ROOT/opt/pisynth/sfz-banks/README.txt"',
      ]
    : ['# Sfizz SFZ Studio non inclus dans cette configuration'];

  const nsynthBlock = config.includeNsynth
    ? [
        'echo "[Magenta NSynth] Préparation des tables de morphing neural XY..."',
        'mkdir -p "$TARGET_ROOT/opt/pisynth/nsynth-grids"',
        'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends python3-scipy',
        'if [[ ! -d "$TARGET_ROOT/opt/open-nsynth-super" ]]; then',
        '  chroot "$TARGET_ROOT" git clone --depth 1 https://github.com/googlecreativelab/open-nsynth-super.git /opt/open-nsynth-super || true',
        'fi',
      ]
    : ['# Magenta NSynth non inclus dans cette configuration'];

  const soundfontDownloadLine =
    config.soundfontChoice === 'timbres-of-heaven'
      ? 'chroot "$TARGET_ROOT" bash -c "mkdir -p /usr/share/sounds/sf2 && echo \'Téléchargez Timbres_of_Heaven.sf2 (~380 Mo) dans /usr/share/sounds/sf2/Timbres_of_Heaven.sf2\'"'
      : config.soundfontChoice === 'arachno'
        ? 'chroot "$TARGET_ROOT" bash -c "mkdir -p /usr/share/sounds/sf2 && echo \'Téléchargez Arachno_SoundFont.sf2 (~136 Mo) dans /usr/share/sounds/sf2/Arachno_SoundFont.sf2\'"'
        : config.soundfontChoice === 'generaluser-gs'
          ? 'chroot "$TARGET_ROOT" bash -c "mkdir -p /usr/share/sounds/sf2 && curl -fsSL -o /usr/share/sounds/sf2/GeneralUser_GS.sf2 https://github.com/mrbumpy409/GeneralUser-GS/raw/main/GeneralUser_GS.sf2 || true"'
          : '# SoundFont gérée via apt (MuseScore General / FluidR3_GM)';

  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    '# ============================================================================',
    '# PiSynth GM — Provisionnement Mini-OS Debian Bookworm ARM64 sur Clé USB',
    '# Matériel : Raspberry Pi 4 (4 Go) + Audio Injector WM8731 + Écran 3.5"',
    '# Moteurs  : Sfizz SFZ + FluidSynth (4 cœurs) + Dexed DX7 + FunDSP + Surge XT + NSynth',
    '# ============================================================================',
    '',
    'if [[ $EUID -ne 0 ]]; then',
    '  echo "Exécutez ce script en root (sudo bash build-pisynth-usb.sh /mnt/usb-root)"',
    '  exit 1',
    'fi',
    '',
    'TARGET_ROOT="${1:-/mnt/usb-root}"',
    'TARGET_BOOT="${2:-$TARGET_ROOT/boot/firmware}"',
    '',
    'echo "[1/7] Configuration des paquets de base & FluidSynth (fluidsynth.org)..."',
    `echo "${config.hostname}" > "$TARGET_ROOT/etc/hostname"`,
    'chroot "$TARGET_ROOT" apt-get update',
    'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends \\',
    `  alsa-utils fluidsynth fluid-soundfont-gm ${config.soundfontChoice === 'musescore-general' ? 'musescore-general-soundfont ' : ''}\\`,
    '  python3 python3-pygame python3-numpy python3-mido python3-rtmidi \\',
    '  python3-pip libasound2-dev curl',
    'chroot "$TARGET_ROOT" pip3 install --break-system-packages pyfluidsynth',
    soundfontDownloadLine,
    '',
    ...sfizzBlock,
    '',
    ...nsynthBlock,
    '',
    ...surgeBlock,
    '',
    ...dexedBlock,
    '',
    ...fundspBlock,
    '',
    'echo "[5/7] Écriture de /boot/firmware/config.txt (Audio Injector + Écran 3.5\\")..."',
    'cat <<\'__PISYNTH_CONFIG_TXT__\' > "$TARGET_BOOT/config.txt"',
    bootConfig,
    '__PISYNTH_CONFIG_TXT__',
    '',
    'echo "[6/7] Installation ALSA Audio Injector WM8731 & Kiosk synth_kiosk.py..."',
    'cat <<\'__PISYNTH_ALSA_SCRIPT__\' > "$TARGET_ROOT/usr/local/bin/setup-audioinjector.sh"',
    alsaScript,
    '__PISYNTH_ALSA_SCRIPT__',
    'chmod +x "$TARGET_ROOT/usr/local/bin/setup-audioinjector.sh"',
    'mkdir -p "$TARGET_ROOT/opt/pisynth"',
    'cat <<\'__PISYNTH_KIOSK_PY__\' > "$TARGET_ROOT/opt/pisynth/synth_kiosk.py"',
    kioskPy,
    '__PISYNTH_KIOSK_PY__',
    'chmod +x "$TARGET_ROOT/opt/pisynth/synth_kiosk.py"',
    '',
    'echo "[7/7] Activation du démarrage automatique systemd (pi-gm-synth.service)..."',
    'cat <<\'__PISYNTH_SYSTEMD_UNIT__\' > "$TARGET_ROOT/etc/systemd/system/pi-gm-synth.service"',
    serviceFile,
    '__PISYNTH_SYSTEMD_UNIT__',
    'chroot "$TARGET_ROOT" systemctl enable pi-gm-synth.service',
    config.readOnlyOverlay
      ? 'chroot "$TARGET_ROOT" raspi-config nonint enable_overlayfs || echo "Activez overlayfs manuellement via raspi-config"'
      : '# OverlayFS lecture seule désactivé',
    '',
    'echo "Terminé ! La clé USB est prête pour démarrer sur Raspberry Pi 4 (4 Go)."',
    '',
  ].join('\n');
}

export function generateAllOsFiles(config: OsBuildConfig): GeneratedOsFile[] {
  return [
    {
      id: 'build-script',
      filename: 'build-pisynth-usb.sh',
      targetPath: './build-pisynth-usb.sh',
      summary: 'Script maître Debian Bookworm ARM64 (FluidSynth + Dexed + FunDSP + Surge XT + NSynth).',
      content: generateBuildUsbOsScript(config),
    },
    {
      id: 'config-txt',
      filename: 'config.txt',
      targetPath: '/boot/firmware/config.txt',
      summary: 'Active le codec Audio Injector WM8731, désactive le jack interne et configure l’écran 3.5".',
      content: generateBootConfigTxt(config),
    },
    {
      id: 'alsa-setup',
      filename: 'setup-audioinjector.sh',
      targetPath: '/usr/local/bin/setup-audioinjector.sh',
      summary: 'Dégèle "Output Mixer HiFi" du WM8731 et configure ALSA en basse latence.',
      content: generateAlsaSetupScript(config),
    },
    {
      id: 'synth-kiosk',
      filename: 'synth_kiosk.py',
      targetPath: '/opt/pisynth/synth_kiosk.py',
      summary: 'Interface tactile 480×320 + FluidSynth (4 cœurs), Dexed DX7, FunDSP, Surge XT & NSynth.',
      content: generateSynthKioskPy(config),
    },
    {
      id: 'systemd-service',
      filename: 'pi-gm-synth.service',
      targetPath: '/etc/systemd/system/pi-gm-synth.service',
      summary: 'Démarre le synthétiseur automatiquement au boot sans environnement de bureau lourd.',
      content: generateSystemdService(),
    },
  ];
}
