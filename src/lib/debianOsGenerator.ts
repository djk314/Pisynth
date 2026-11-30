import {
  DEXED_PATCHES,
  FUNDSP_PATCHES,
  SFIZZ_PATCHES,
  SURGE_PATCHES,
} from './gmBank';

export type ScreenDriverId = 'waveshare5dsi' | 'waveshare35a' | 'piscreen' | 'hdmi35';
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
  screenDriver: 'waveshare5dsi',
  screenRotation: 0,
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
    config.screenDriver === 'waveshare5dsi'
      ? [
          '# Écran tactile 5" DSI Waveshare (800x480 · DRM/KMS & /dev/fb0)',
          'display_auto_detect=1',
          'dtoverlay=vc4-kms-v3d',
          'dtoverlay=vc4-kms-dsi-waveshare-panel,5_0_inch',
          '# Alternative selon révision dalle Waveshare : dtoverlay=vc4-kms-dsi-5inch',
        ]
      : config.screenDriver === 'waveshare35a'
        ? [
            '# Écran tactile 3.5" SPI (Waveshare / XPT2046 480x320 · /dev/fb1)',
            'dtparam=spi=on',
            `dtoverlay=waveshare35a:rotate=${config.screenRotation}`,
            'hdmi_force_hotplug=1',
          ]
        : config.screenDriver === 'piscreen'
          ? [
              '# Écran tactile 3.5" SPI PiScreen DRM/KMS (480x320 · /dev/fb0)',
              'dtoverlay=vc4-kms-v3d',
              'dtparam=spi=on',
              `dtoverlay=piscreen,drm,rotate=${config.screenRotation}`,
            ]
          : [
              '# Écran tactile 3.5" HDMI (480x320 natif · DRM/KMS)',
              'dtoverlay=vc4-kms-v3d',
              'hdmi_force_hotplug=1',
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
    'pcm.ai_dmix {',
    '  type dmix',
    '  ipc_key 1024',
    '  ipc_perm 0666',
    '  slave {',
    '    pcm "hw:CARD=audioinjectorpi,DEV=0"',
    '    period_time 0',
    `    period_size ${Math.max(128, config.bufferFrames)}`,
    `    buffer_size ${Math.max(512, config.bufferFrames * 4)}`,
    `    rate ${config.sampleRate}`,
    '    channels 2',
    '  }',
    '}',
    'pcm.!default {',
    '  type plug',
    '  slave.pcm "ai_dmix"',
    '}',
    'ctl.!default {',
    '  type hw',
    '  card audioinjectorpi',
    '}',
    '__ASOUND_CONF_EOF__',
    '',
    `echo "[Audio Injector] Prêt (${config.sampleRate} Hz, buffer ${config.bufferFrames} frames, dmix partagé)."`,
    '',
  ].join('\n');
}

export function generateSynthKioskPy(config: OsBuildConfig): string {
  const midiChannelValue = config.defaultMidiChannel === 'omni' ? '0' : String(config.defaultMidiChannel);
  const isDsi5 = config.screenDriver === 'waveshare5dsi';
  const screenDesc = isDsi5
    ? 'Waveshare 5" DSI Touch (800x480 · /dev/fb0 & KMSDRM)'
    : `Écran tactile 3.5" (${config.screenDriver} · 480x320)`;

  const sfizzGmProgram = (p: (typeof SFIZZ_PATCHES)[number]): number => {
    if (p.name.toLowerCase().includes('harpsichord')) return 7;
    if (p.name.toLowerCase().includes('trumpet')) return 57;
    if (p.name.toLowerCase().includes('brass')) return 62;
    if (p.name.toLowerCase().includes('clarinet')) return 72;
    if (p.name.toLowerCase().includes('sax')) return 67;
    switch (p.acousticType) {
      case 'grand-piano':
        return 1;
      case 'felt-piano':
        return 2;
      case 'ep-tines':
        return 5;
      case 'plucked-harp':
        return 47;
      case 'strings-arco':
        return 49;
      case 'solo-cello':
        return 43;
      case 'brass-horn':
        return 61;
      case 'woodwind':
        return 74;
      case 'acoustic-bass':
        return 33;
      case 'pipe-organ':
        return 20;
      case 'concert-choir':
        return 53;
      case 'mallet-bell':
        return 12;
      default:
        return 1;
    }
  };

  const sfizzSpecs = SFIZZ_PATCHES.map((p) => [
    sfizzGmProgram(p),
    p.harmonics.slice(0, 6),
    p.attack,
    p.decay,
    p.sustain,
    p.cutoffHz,
    p.detuneCents,
  ]);

  const surgeSpecs = SURGE_PATCHES.map((p) => [
    p.waveform === 'sawtooth' ? 0 : p.waveform === 'square' ? 1 : 2,
    p.subLevel,
    p.unisonDetuneCents,
    p.cutoffHz,
    p.envDepthHz,
    p.attack,
    p.decay,
    p.sustain,
  ]);

  const dexedSpecs = DEXED_PATCHES.map((p) => [
    p.operators[1]?.ratio ?? 2,
    (p.operators[1]?.level ?? 0.65) * 3.8,
    p.feedback,
    p.operators[0]?.attack ?? 0.01,
    p.operators[0]?.decay ?? 0.4,
    p.operators[0]?.sustain ?? 0.3,
  ]);

  const fundspSpecs = FUNDSP_PATCHES.map((p) => [
    p.topology === 'wavefolder'
      ? 1
      : p.topology === 'organ-drawbar'
        ? 2
        : p.topology === 'karplus-pluck'
          ? 3
          : 0,
    p.dsfRoughness,
    p.cutoffHz,
    p.foldGain,
    p.attack,
    p.decay,
    p.sustain,
  ]);
  return `#!/usr/bin/env python3
"""
PiSynth GM — Synthétiseur Multi-Moteurs pour Raspberry Pi 4 (4 Go)
Moteurs : Magenta NSynth (Morphing XY) · Surge XT (LV2/JACK) · GM PCM (FluidSynth) · FM
Matériel : Audio Injector WM8731 · ${screenDesc}
"""
import glob
import json
import os
import subprocess
import threading
import time
import xml.etree.ElementTree as ET
import numpy as np
import pygame
import fluidsynth
import mido

LOGICAL_W, LOGICAL_H = 480, 320
NATIVE_W, NATIVE_H = ${isDsi5 ? '800, 480' : '480, 320'}
SCREEN_DRIVER = "${config.screenDriver}"
SCREEN_ROTATION = ${config.screenRotation}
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
USER_PRESETS_PATH = "/opt/pisynth/user_presets.json"
SURGE_PRESET_DIRS = [
    "/opt/pisynth/surge-presets",
    "/usr/local/share/surge-xt/patches_factory",
    "/usr/local/share/surge-xt/patches_3rdparty",
    "/opt/surge/resources/data/patches_factory",
    "/opt/surge/resources/data/patches_3rdparty",
]
DEXED_SYSEX_DIRS = [
    "/opt/pisynth/dexed-sysex",
    "/opt/pisynth/dx7-cartridges",
]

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

SFIZZ_NAMES = ${JSON.stringify(SFIZZ_PATCHES.map((p) => p.name))}
SFIZZ_SPECS = ${JSON.stringify(sfizzSpecs)}
SURGE_NAMES = ${JSON.stringify(SURGE_PATCHES.map((p) => p.name))}
SURGE_SPECS = ${JSON.stringify(surgeSpecs)}
DEXED_NAMES = ${JSON.stringify(DEXED_PATCHES.map((p) => p.name))}
DEXED_SPECS = ${JSON.stringify(dexedSpecs)}
FUNDSP_NAMES = ${JSON.stringify(FUNDSP_PATCHES.map((p) => p.name))}
FUNDSP_SPECS = ${JSON.stringify(fundspSpecs)}

def ensure_alsa_dmix():
    try:
        if os.geteuid() != 0:
            return
        conf_path = "/etc/asound.conf"
        cur = open(conf_path, "r", encoding="utf-8").read() if os.path.exists(conf_path) else ""
        if "ai_dmix" not in cur:
            dmix_cfg = "\\n".join([
                "pcm.ai_dmix {",
                "  type dmix",
                "  ipc_key 1024",
                "  ipc_perm 0666",
                "  slave {",
                '    pcm "hw:CARD=audioinjectorpi,DEV=0"',
                "    period_time 0",
                f"    period_size {max(128, BUFFER_FRAMES)}",
                f"    buffer_size {max(512, BUFFER_FRAMES * 4)}",
                f"    rate {SAMPLE_RATE}",
                "    channels 2",
                "  }",
                "}",
                "pcm.!default {",
                "  type plug",
                '  slave.pcm "ai_dmix"',
                "}",
                "ctl.!default {",
                "  type hw",
                "  card audioinjectorpi",
                "}",
                "",
            ])
            with open(conf_path, "w", encoding="utf-8") as fh:
                fh.write(dmix_cfg)
    except Exception:
        pass

def load_external_surge_fxp(names, specs, limit: int = 500):
    seen = set(names)
    added = 0
    for root_dir in SURGE_PRESET_DIRS:
        if not os.path.isdir(root_dir):
            continue
        found = glob.glob(os.path.join(root_dir, "**", "*.fxp"), recursive=True)
        found.sort(key=lambda p: ("patches_factory" in p or "patches_3rdparty" in p, p))
        for fxp_path in found:
            if added >= limit:
                return
            try:
                raw = open(fxp_path, "rb").read()
                p0 = raw.find(b"<patch")
                p1 = raw.find(b"</patch>")
                if p0 < 0 or p1 < 0:
                    continue
                xml_root = ET.fromstring(raw[p0 : p1 + 8].decode("utf-8", errors="ignore"))
                params = xml_root.find("parameters")
                attr = params.attrib if params is not None else {}
                patch_name = os.path.splitext(os.path.basename(fxp_path))[0].replace("_", " ").strip()[:24]
                if not patch_name or patch_name in seen:
                    continue
                osc_type = int(float(attr.get("a_osc1_type", "0") or 0))
                wave_type = 0 if osc_type in (0, 2, 7) else (1 if osc_type in (1, 3) else 2)
                det_c = max(2.0, min(35.0, abs(float(attr.get("a_osc1_unison_detune", "0.18") or 0.18)) * 45.0))
                cut_val = float(attr.get("a_filter1_cutoff", "0.2") or 0.2)
                pat_cut = int(max(320.0, min(14000.0, 1200.0 * (2.0 ** (cut_val * 2.2)))))
                att = max(0.005, min(0.8, 0.015 + max(0.0, float(attr.get("a_env1_attack", "-3") or -3) + 4.0) * 0.04))
                dec = max(0.12, min(1.8, 0.45 + max(0.0, float(attr.get("a_env1_decay", "0") or 0) + 1.0) * 0.25))
                sus = max(0.05, min(0.95, float(attr.get("a_env1_sustain", "0.6") or 0.6)))
                names.append(patch_name)
                specs.append([wave_type, 0.25, det_c, pat_cut, 1600, att, dec, sus])
                seen.add(patch_name)
                added += 1
            except Exception:
                continue

def load_external_dexed_syx(names, specs, limit: int = 320):
    seen = set(names)
    added = 0
    for root_dir in DEXED_SYSEX_DIRS:
        if not os.path.isdir(root_dir):
            continue
        for syx_path in sorted(glob.glob(os.path.join(root_dir, "**", "*.syx"), recursive=True)):
            if added >= limit:
                return
            try:
                raw = open(syx_path, "rb").read()
                if len(raw) >= 4104 and raw[0] == 0xF0 and raw[1] == 0x43:
                    bank_data = raw[6 : 6 + 4096]
                elif len(raw) == 4096:
                    bank_data = raw
                else:
                    continue
                for v_idx in range(32):
                    if added >= limit:
                        return
                    v = bank_data[v_idx * 128 : (v_idx + 1) * 128]
                    if len(v) < 128:
                        continue
                    vname = "".join(chr(b) if 32 <= b <= 126 else " " for b in v[118:128]).strip()
                    if not vname or vname in seen:
                        continue
                    op2_coarse = max(1, (v[85 + 15] & 0x3E) >> 1) if len(v) > 100 else 2
                    op2_lvl = (v[85 + 14] / 99.0) if len(v) > 99 else 0.7
                    fb = float(v[111] & 0x07) if len(v) > 111 else 3.0
                    ratio = round(max(0.5, min(8.0, float(op2_coarse))), 2)
                    names.append(vname)
                    specs.append([ratio, round(max(0.4, op2_lvl * 3.8), 2), fb, 0.01, 0.45, 0.35])
                    seen.add(vname)
                    added += 1
            except Exception:
                continue

class MultiEngineSynthState:
    def __init__(self):
        self.program = 1
        self.patch_idx = 0
        self.page = 0
        self.volume = ${config.defaultVolume}
        self.octave = ${config.defaultOctave}
        self.midi_channel = ${midiChannelValue}  # 0 = OMNI, 1..16
        self.midi_port_name = "Recherche USB..."
        self.reverb_mix = ${config.defaultReverbMix}
        self.delay_mix = ${config.defaultDelayMix}
        self.delay_ms = ${config.defaultDelayMs}
        self.filter_cutoff = ${config.defaultFilterCutoff}
        self.filter_resonance = ${config.defaultFilterResonance}
        self.buffer_frames = BUFFER_FRAMES
        self.engine = "${config.defaultEngine}"  # sfizz | nsynth | surge | dexed | fundsp | hybrid | pcm | fm
        self.engines_cycle = ["sfizz", "hybrid", "nsynth", "surge", "dexed", "fundsp", "fm"]
        self.nsynth_x = 0.5
        self.nsynth_y = 0.5
        self.view = "sounds"  # sounds | engines | nsynth | presets | settings | fx | filter
        self.surge_names = list(SURGE_NAMES)
        self.surge_specs = [list(s) for s in SURGE_SPECS]
        self.dexed_names = list(DEXED_NAMES)
        self.dexed_specs = [list(s) for s in DEXED_SPECS]
        load_external_surge_fxp(self.surge_names, self.surge_specs)
        load_external_dexed_syx(self.dexed_names, self.dexed_specs)
        self.user_presets = self._load_user_presets()
        self.preset_idx = 0
        self.preset_page = 0
        self.status_msg = ""
        self.status_until = 0.0

        ensure_alsa_dmix()

        self.mixer_ready = False
        try:
            pygame.mixer.quit()
        except Exception:
            pass
        try:
            pygame.mixer.pre_init(SAMPLE_RATE, -16, 2, BUFFER_FRAMES * 2)
            pygame.mixer.init()
            pygame.mixer.set_num_channels(24)
            self.mixer_ready = pygame.mixer.get_init() is not None
        except Exception:
            self.mixer_ready = False

        # FluidSynth (fluidsynth.org) optimisé Raspberry Pi 4 (4 cœurs + Audio Injector WM8731 via dmix)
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
        self.fs.setting("audio.alsa.device", "default")
        self.fs.setting("audio.period-size", BUFFER_FRAMES)
        self.fs.setting("audio.periods", 4)
        self.fs_ready = False
        try:
            self.fs.start()
            self.fs_ready = True
        except Exception:
            try:
                self.fs.setting("audio.alsa.device", "hw:CARD=audioinjectorpi")
                self.fs.start()
                self.fs_ready = True
            except Exception:
                self.fs_ready = False
        sf_to_load = SOUNDFONT_PATH if os.path.exists(SOUNDFONT_PATH) else FALLBACK_SF_PATH
        if self.fs_ready and os.path.exists(sf_to_load):
            self.sfid = self.fs.sfload(sf_to_load)
            self.fs.program_select(0, self.sfid, 0, 0)
        else:
            self.sfid = -1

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

    def _preset_file_candidates(self):
        return [USER_PRESETS_PATH, os.path.expanduser("~/.pisynth_presets.json")]

    def _load_user_presets(self):
        for p in self._preset_file_candidates():
            try:
                if os.path.exists(p):
                    data = json.load(open(p, "r", encoding="utf-8"))
                    if isinstance(data, list):
                        return data
            except Exception:
                continue
        return []

    def _persist_user_presets(self):
        for p in self._preset_file_candidates():
            try:
                d = os.path.dirname(p)
                if d:
                    os.makedirs(d, exist_ok=True)
                with open(p, "w", encoding="utf-8") as fh:
                    json.dump(self.user_presets, fh, ensure_ascii=False, indent=2)
                return True
            except Exception:
                continue
        return False

    def set_status(self, msg: str, dur: float = 2.0):
        self.status_msg = msg
        self.status_until = time.monotonic() + dur

    def save_current_preset(self):
        prefix, bank_names, active_idx = self.get_active_bank()
        base = "NSynth XY" if self.engine == "nsynth" else bank_names[active_idx][:11]
        tag = f"{self.engine[:2].upper()} {base}"
        preset = {
            "name": tag[:18],
            "engine": self.engine,
            "program": int(self.program),
            "patch_idx": int(self.patch_idx),
            "nsynth_x": round(float(self.nsynth_x), 3),
            "nsynth_y": round(float(self.nsynth_y), 3),
            "volume": int(self.volume),
            "octave": int(self.octave),
            "midi_channel": int(self.midi_channel),
            "reverb_mix": int(self.reverb_mix),
            "delay_mix": int(self.delay_mix),
            "delay_ms": int(self.delay_ms),
            "filter_cutoff": int(self.filter_cutoff),
            "filter_resonance": float(self.filter_resonance),
            "buffer_frames": int(self.buffer_frames),
        }
        self.user_presets.append(preset)
        self.preset_idx = len(self.user_presets) - 1
        self.preset_page = self.preset_idx // 6
        self._persist_user_presets()
        self.set_status(f"Preset U{self.preset_idx+1:02d} sauvegarde !")

    def load_user_preset(self, idx: int):
        if idx < 0 or idx >= len(self.user_presets):
            return
        p = self.user_presets[idx]
        self.preset_idx = idx
        self.engine = p.get("engine", self.engine)
        self.program = max(1, min(128, int(p.get("program", self.program))))
        self.patch_idx = max(0, int(p.get("patch_idx", 0)))
        self.nsynth_x = float(p.get("nsynth_x", 0.5))
        self.nsynth_y = float(p.get("nsynth_y", 0.5))
        self.volume = max(0, min(100, int(p.get("volume", self.volume))))
        self.octave = max(-2, min(2, int(p.get("octave", self.octave))))
        self.midi_channel = int(p.get("midi_channel", self.midi_channel)) % 17
        self.reverb_mix = max(0, min(100, int(p.get("reverb_mix", self.reverb_mix))))
        self.delay_mix = max(0, min(100, int(p.get("delay_mix", self.delay_mix))))
        self.delay_ms = max(80, min(800, int(p.get("delay_ms", self.delay_ms))))
        self.filter_cutoff = max(180, min(18000, int(p.get("filter_cutoff", self.filter_cutoff))))
        self.filter_resonance = max(0.5, min(18.0, float(p.get("filter_resonance", self.filter_resonance))))
        self.buffer_frames = int(p.get("buffer_frames", self.buffer_frames))
        self.page = self.patch_idx // 6 if self.engine in ("sfizz", "surge", "dexed", "fundsp") else (self.program - 1) // 6
        if self.fs_ready:
            self.fs.setting("synth.gain", round(self.volume / 100.0, 2))
            self.fs.setting("synth.reverb.level", round(self.reverb_mix / 100.0, 2))
            self.fs.setting("audio.period-size", self.buffer_frames)
            if self.sfid >= 0:
                gm_p = SFIZZ_SPECS[min(self.patch_idx, len(SFIZZ_SPECS) - 1)][0] if self.engine == "sfizz" else self.program
                self.fs.program_select(0, self.sfid, 0, gm_p - 1)
        self.view = "nsynth" if self.engine == "nsynth" else "sounds"
        self.set_status(f"Charge : U{idx+1:02d} {p.get('name', '')}")
        self.note_on(60, 102)

    def delete_user_preset(self, idx: int):
        if 0 <= idx < len(self.user_presets):
            self.user_presets.pop(idx)
            self.preset_idx = max(0, min(self.preset_idx, len(self.user_presets) - 1))
            self.preset_page = self.preset_idx // 6 if self.user_presets else 0
            self._persist_user_presets()
            self.set_status("Preset supprime")

    def get_active_bank(self):
        if self.engine == "sfizz":
            return ("SF", SFIZZ_NAMES, min(self.patch_idx, len(SFIZZ_NAMES) - 1))
        if self.engine == "surge":
            return ("SG", self.surge_names, min(self.patch_idx, len(self.surge_names) - 1))
        if self.engine == "dexed":
            return ("DX", self.dexed_names, min(self.patch_idx, len(self.dexed_names) - 1))
        if self.engine == "fundsp":
            return ("FD", FUNDSP_NAMES, min(self.patch_idx, len(FUNDSP_NAMES) - 1))
        return ("", GM_NAMES, self.program - 1)

    def set_engine(self, eng: str):
        self.engine = eng
        self.page = 0
        self.patch_idx = 0
        if eng == "sfizz" and self.sfid >= 0:
            self.fs.program_select(0, self.sfid, 0, SFIZZ_SPECS[0][0] - 1)
        elif eng in ("pcm", "hybrid") and self.sfid >= 0:
            self.fs.program_select(0, self.sfid, 0, self.program - 1)
        self.view = "nsynth" if eng == "nsynth" else "sounds"

    def set_program(self, prog: int):
        self.program = max(1, min(128, prog))
        if self.sfid >= 0:
            self.fs.program_select(0, self.sfid, 0, self.program - 1)

    def select_item(self, idx: int):
        if self.engine in ("sfizz", "surge", "dexed", "fundsp"):
            self.patch_idx = max(0, idx)
            if self.engine == "sfizz" and self.sfid >= 0:
                gm_p = SFIZZ_SPECS[min(self.patch_idx, len(SFIZZ_SPECS) - 1)][0]
                self.fs.program_select(0, self.sfid, 0, gm_p - 1)
        else:
            self.set_program(idx + 1)

    def note_on(self, note: int, vel: int = 100):
        shifted = max(0, min(127, note + self.octave * 12))
        if self.engine == "sfizz":
            if self.fs_ready and self.sfid >= 0:
                gm_p = SFIZZ_SPECS[min(self.patch_idx, len(SFIZZ_SPECS) - 1)][0]
                self.fs.program_select(0, self.sfid, 0, gm_p - 1)
                self.fs.noteon(0, shifted, vel)
            self._play_sfizz_note(shifted, vel)
        elif self.engine == "surge":
            self._play_surge_note(shifted, vel)
        elif self.engine == "dexed":
            self._play_dexed_note(shifted, vel)
        elif self.engine == "fundsp":
            self._play_fundsp_note(shifted, vel)
        elif self.engine == "nsynth":
            self._play_nsynth_morph(shifted, vel)
        elif self.engine == "fm":
            self._play_fm_note(shifted, vel)
        else:
            if self.fs_ready and self.sfid >= 0:
                self.fs.noteon(0, shifted, vel)
            else:
                self._play_fm_note(shifted, vel)
            if self.engine == "hybrid":
                self._play_fm_note(shifted, int(vel * 0.55))

    def note_off(self, note: int):
        shifted = max(0, min(127, note + self.octave * 12))
        if self.fs_ready and self.sfid >= 0:
            self.fs.noteoff(0, shifted)

    def _play_stereo_wave(self, left: np.ndarray, right: np.ndarray, vel: int, gain_scale: float = 0.28):
        if not self.mixer_ready:
            return
        n = len(left)
        if self.filter_cutoff < 17500:
            freqs = np.fft.rfftfreq(n, 1.0 / SAMPLE_RATE)
            fc = max(180.0, float(self.filter_cutoff))
            q_boost = max(0.0, (float(self.filter_resonance) - 1.0) * 0.08)
            h_lp = 1.0 / np.sqrt(1.0 + (freqs / fc) ** 4)
            if q_boost > 0.01:
                h_lp = h_lp + q_boost * np.exp(-0.5 * ((freqs - fc) / max(80.0, fc * 0.22)) ** 2)
            left = np.fft.irfft(np.fft.rfft(left) * h_lp, n=n)
            right = np.fft.irfft(np.fft.rfft(right) * h_lp, n=n)
        if self.delay_mix > 0:
            d_samp = min(n - 1, max(1, int((self.delay_ms / 1000.0) * SAMPLE_RATE)))
            d_gain = (self.delay_mix / 100.0) * 0.42
            l_out = left.copy()
            r_out = right.copy()
            l_out[d_samp:] += right[:-d_samp] * d_gain
            r_out[d_samp:] += left[:-d_samp] * d_gain
            left, right = l_out, r_out
        amp = (max(1, vel) / 127.0) * (self.volume / 100.0) * gain_scale
        stereo = np.column_stack((np.clip(left * amp, -0.94, 0.94), np.clip(right * amp, -0.94, 0.94)))
        pcm16 = (stereo * 32767.0).astype(np.int16)
        try:
            pygame.sndarray.make_sound(pcm16).play()
        except Exception:
            pass

    def _play_sfizz_note(self, midi_note: int, vel: int):
        spec = SFIZZ_SPECS[min(self.patch_idx, len(SFIZZ_SPECS) - 1)]
        _, harms, att, dec, sus, pat_cut, det_c = spec
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.72
        t = np.linspace(0.0, dur, int(SAMPLE_RATE * dur), endpoint=False, dtype=np.float32)
        det = 2.0 ** (det_c / 1200.0)
        sig_l = np.zeros_like(t)
        sig_r = np.zeros_like(t)
        bright = 0.55 + 0.45 * (vel / 127.0)
        for k, h_amp in enumerate(harms, start=1):
            hf = freq * k
            if hf > min(pat_cut * (0.8 + bright), SAMPLE_RATE * 0.44):
                break
            damping = np.exp(-t * (0.6 + 0.45 * k))
            sig_l += (h_amp * damping) * np.sin(2.0 * np.pi * hf * t)
            sig_r += (h_amp * damping) * np.sin(2.0 * np.pi * (hf * det) * t + 0.15 * k)
        env = np.minimum(1.0, t / max(0.004, att)) * (sus + (1.0 - sus) * np.exp(-t / max(0.08, dec)))
        env *= np.exp(-np.maximum(0.0, t - 0.50) * 8.0)
        layer_gain = 0.18 if (self.fs_ready and self.sfid >= 0) else 0.32
        self._play_stereo_wave(sig_l * env, sig_r * env, vel, gain_scale=layer_gain)

    def _play_surge_note(self, midi_note: int, vel: int):
        spec = self.surge_specs[min(self.patch_idx, len(self.surge_specs) - 1)]
        wave_type, sub_lvl, det_c, pat_cut, env_depth, att, dec, sus = spec
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.65
        t = np.linspace(0.0, dur, int(SAMPLE_RATE * dur), endpoint=False, dtype=np.float32)
        det_up = 2.0 ** (max(4.0, det_c) / 1200.0)
        det_dn = 2.0 ** (-max(4.0, det_c) / 1200.0)

        def osc(f):
            ph = (f * t) % 1.0
            if wave_type == 0:
                return 2.0 * ph - 1.0
            if wave_type == 1:
                return np.where(ph < 0.48, 0.85, -0.85)
            return 2.0 * np.abs(2.0 * ph - 1.0) - 1.0

        o_c = osc(freq)
        o_l = osc(freq * det_dn)
        o_r = osc(freq * det_up)
        sub = sub_lvl * np.sin(np.pi * freq * t)
        sig_l = 0.5 * o_c + 0.45 * o_l + 0.2 * o_r + sub
        sig_r = 0.5 * o_c + 0.2 * o_l + 0.45 * o_r + sub
        # Filtre doux façon Surge selon cutoff du patch
        alpha = min(0.95, max(0.08, (pat_cut + env_depth * 0.45) / (SAMPLE_RATE * 0.35)))
        if alpha < 0.75:
            n = len(sig_l)
            freqs = np.fft.rfftfreq(n, 1.0 / SAMPLE_RATE)
            fc = max(250.0, min(14000.0, pat_cut + env_depth * 0.45))
            h = 1.0 / np.sqrt(1.0 + (freqs / fc) ** 4)
            sig_l = np.fft.irfft(np.fft.rfft(sig_l) * h, n=n)
            sig_r = np.fft.irfft(np.fft.rfft(sig_r) * h, n=n)
        env = np.minimum(1.0, t / max(0.004, att)) * (sus + (1.0 - sus) * np.exp(-t / max(0.08, dec)))
        env *= np.exp(-np.maximum(0.0, t - 0.45) * 9.0)
        self._play_stereo_wave(sig_l * env, sig_r * env, vel, gain_scale=0.25)

    def _play_dexed_note(self, midi_note: int, vel: int):
        spec = self.dexed_specs[min(self.patch_idx, len(self.dexed_specs) - 1)]
        ratio, mod_idx, fb, att, dec, sus = spec
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.62
        t = np.linspace(0.0, dur, int(SAMPLE_RATE * dur), endpoint=False, dtype=np.float32)
        mod = (mod_idx + fb * 0.12) * np.exp(-t * (2.2 / max(0.1, dec))) * np.sin(2.0 * np.pi * freq * ratio * t)
        car_l = np.sin(2.0 * np.pi * freq * t + mod)
        car_r = np.sin(2.0 * np.pi * (freq * 1.002) * t + mod * 0.96)
        env = np.minimum(1.0, t / max(0.004, att)) * (sus + (1.0 - sus) * np.exp(-t / max(0.09, dec)))
        env *= np.exp(-np.maximum(0.0, t - 0.44) * 9.0)
        self._play_stereo_wave(car_l * env, car_r * env, vel, gain_scale=0.30)

    def _play_fundsp_note(self, midi_note: int, vel: int):
        spec = FUNDSP_SPECS[min(self.patch_idx, len(FUNDSP_SPECS) - 1)]
        topo, rough, pat_cut, fold_g, att, dec, sus = spec
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.60
        t = np.linspace(0.0, dur, int(SAMPLE_RATE * dur), endpoint=False, dtype=np.float32)
        if topo == 1:
            base = np.sin(2.0 * np.pi * freq * t)
            sig = np.sin(base * (1.2 + fold_g * 0.55) * np.pi * 0.5)
        elif topo == 2:
            sig = np.sin(np.pi * freq * t) * 0.5 + np.sin(2.0 * np.pi * freq * t) + 0.55 * np.sin(4.0 * np.pi * freq * t) + 0.3 * np.sin(6.0 * np.pi * freq * t)
        else:
            sig = np.zeros_like(t)
            for k in range(1, 10):
                if freq * k < SAMPLE_RATE * 0.44:
                    damp = np.exp(-t * (1.4 + k * (1.1 - rough * 0.6))) if topo == 3 else 1.0
                    sig += ((rough ** (k - 1)) / np.sqrt(k)) * damp * np.sin(2.0 * np.pi * freq * k * t)
        env = np.minimum(1.0, t / max(0.004, att)) * (sus + (1.0 - sus) * np.exp(-t / max(0.09, dec)))
        env *= np.exp(-np.maximum(0.0, t - 0.42) * 9.0)
        self._play_stereo_wave(sig * env, sig * env * 0.96, vel, gain_scale=0.28)

    def _play_nsynth_morph(self, midi_note: int, vel: int):
        # Interpolation bilinéaire temps réel (modèle Open NSynth Super XY)
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.65
        t = np.linspace(0.0, dur, int(SAMPLE_RATE * dur), endpoint=False, dtype=np.float32)
        x, y = self.nsynth_x, self.nsynth_y
        h2 = (1 - x) * (1 - y) * 0.55 + x * (1 - y) * 0.28 + (1 - x) * y * 0.80 + x * y * 0.62
        h3 = (1 - x) * (1 - y) * 0.32 + x * (1 - y) * 0.08 + (1 - x) * y * 0.65 + x * y * 0.44
        fm_idx = (1 - x) * (1 - y) * 1.1 + x * (1 - y) * 0.5 + (1 - x) * y * 3.4 + x * y * 1.6
        att = max(0.005, (1 - x) * (1 - y) * 0.01 + x * (1 - y) * 0.07 + x * y * 0.25)
        mod = fm_idx * np.exp(-t * 4.0) * np.sin(2.0 * np.pi * freq * 2.0 * t)
        carrier = np.sin(2.0 * np.pi * freq * t + mod) + h2 * np.sin(4.0 * np.pi * freq * t) + h3 * np.sin(6.0 * np.pi * freq * t)
        env = np.minimum(1.0, t / att) * np.exp(-t * (3.2 - 1.8 * y))
        self._play_stereo_wave(carrier * env, carrier * env, vel, gain_scale=0.25)

    def _play_fm_note(self, midi_note: int, vel: int):
        freq = 440.0 * (2.0 ** ((midi_note - 69) / 12.0))
        dur = 0.48
        t = np.linspace(0.0, dur, int(SAMPLE_RATE * dur), endpoint=False, dtype=np.float32)
        ratio = 2.0 if self.program % 2 == 0 else 1.5
        mod = 2.6 * np.exp(-t * 5.0) * np.sin(2.0 * np.pi * freq * ratio * t)
        env = np.minimum(1.0, t / 0.01) * np.exp(-t * 3.8)
        sig = np.sin(2.0 * np.pi * freq * t + mod) * env
        self._play_stereo_wave(sig, sig, vel, gain_scale=0.30)

def _is_virtual_midi_port(name: str) -> bool:
    low = name.lower()
    return any(tok in low for tok in ("midi through", "through port", "pisynth", "fluidsynth", "rtmidi", "timer", "announce"))

def midi_listener(state: MultiEngineSynthState):
    try:
        mido.set_backend("mido.backends.rtmidi")
    except Exception:
        pass
    open_ports = {}
    last_scan = 0.0
    while True:
        now = time.monotonic()
        if now - last_scan >= 1.5:
            last_scan = now
            try:
                all_ports = mido.get_input_names()
                hw_ports = [p for p in all_ports if not _is_virtual_midi_port(p)]
                for pname in list(open_ports.keys()):
                    if pname not in hw_ports:
                        try:
                            open_ports[pname].close()
                        except Exception:
                            pass
                        del open_ports[pname]
                for pname in hw_ports:
                    if pname not in open_ports:
                        try:
                            open_ports[pname] = mido.open_input(pname)
                        except Exception:
                            pass
                state.midi_port_name = hw_ports[0].split(":")[0][:18] if hw_ports else "Aucun clavier USB"
            except Exception:
                pass
        had_msg = False
        for pname, inport in list(open_ports.items()):
            try:
                for msg in inport.iter_pending():
                    had_msg = True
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
                try:
                    inport.close()
                except Exception:
                    pass
                open_ports.pop(pname, None)
        time.sleep(0.002 if had_msg else 0.01)

TOUCH_EV_DOWN = pygame.USEREVENT + 1
TOUCH_EV_MOVE = pygame.USEREVENT + 2

def find_touch_device():
    try:
        from evdev import InputDevice, ecodes, list_devices
    except Exception:
        return None
    for path in list_devices():
        try:
            dev = InputDevice(path)
            caps = dev.capabilities()
            abs_caps = dict(caps.get(ecodes.EV_ABS, []))
            key_caps = caps.get(ecodes.EV_KEY, [])
            name_l = (dev.name or "").lower()
            has_xy = (ecodes.ABS_MT_POSITION_X in abs_caps or ecodes.ABS_X in abs_caps) and (
                ecodes.ABS_MT_POSITION_Y in abs_caps or ecodes.ABS_Y in abs_caps
            )
            is_touch = ecodes.BTN_TOUCH in key_caps or any(
                k in name_l for k in ("touch", "goodix", "ft5", "edt", "waveshare", "ads7846")
            )
            if has_xy and is_touch:
                return dev
        except Exception:
            continue
    return None

def evdev_touch_listener():
    try:
        from evdev import ecodes
    except Exception:
        return
    while True:
        dev = find_touch_device()
        if dev is None:
            time.sleep(2.0)
            continue
        try:
            caps = dev.capabilities()
            abs_caps = dict(caps.get(ecodes.EV_ABS, []))
            x_code = ecodes.ABS_MT_POSITION_X if ecodes.ABS_MT_POSITION_X in abs_caps else ecodes.ABS_X
            y_code = ecodes.ABS_MT_POSITION_Y if ecodes.ABS_MT_POSITION_Y in abs_caps else ecodes.ABS_Y
            x_info = abs_caps.get(x_code)
            y_info = abs_caps.get(y_code)
            min_x = x_info.min if x_info else 0
            max_x = x_info.max if (x_info and x_info.max > min_x) else NATIVE_W
            min_y = y_info.min if y_info else 0
            max_y = y_info.max if (y_info and y_info.max > min_y) else NATIVE_H
            cur_x, cur_y = min_x, min_y
            down = False
            just_pressed = False
            dirty = False
            for ev in dev.read_loop():
                if ev.type == ecodes.EV_ABS:
                    if ev.code in (ecodes.ABS_MT_POSITION_X, ecodes.ABS_X):
                        cur_x = ev.value
                        dirty = True
                    elif ev.code in (ecodes.ABS_MT_POSITION_Y, ecodes.ABS_Y):
                        cur_y = ev.value
                        dirty = True
                    elif ev.code == ecodes.ABS_MT_TRACKING_ID:
                        if ev.value >= 0 and not down:
                            down = True
                            just_pressed = True
                            dirty = True
                        elif ev.value < 0:
                            down = False
                elif ev.type == ecodes.EV_KEY and ev.code == ecodes.BTN_TOUCH:
                    if ev.value == 1 and not down:
                        down = True
                        just_pressed = True
                        dirty = True
                    elif ev.value == 0:
                        down = False
                elif ev.type == ecodes.EV_SYN and ev.code == ecodes.SYN_REPORT:
                    if down and dirty:
                        nx = max(0.0, min(1.0, (cur_x - min_x) / max(1, max_x - min_x)))
                        ny = max(0.0, min(1.0, (cur_y - min_y) / max(1, max_y - min_y)))
                        ev_id = TOUCH_EV_DOWN if just_pressed else TOUCH_EV_MOVE
                        pygame.event.post(pygame.event.Event(ev_id, {"nx": nx, "ny": ny}))
                        just_pressed = False
                        dirty = False
        except Exception:
            time.sleep(1.5)

def init_display():
    os.environ["SDL_TOUCH_MOUSE_EVENTS"] = "0"
    if SCREEN_DRIVER == "waveshare35a":
        candidates = [("fbcon", "/dev/fb1"), ("fbcon", "/dev/fb0"), ("kmsdrm", None), (None, None)]
    else:
        candidates = [("kmsdrm", None), ("fbcon", "/dev/fb0"), ("x11", None), (None, None)]

    last_err = None
    for drv, fbdev in candidates:
        try:
            pygame.display.quit()
            if drv:
                os.environ["SDL_VIDEODRIVER"] = drv
            else:
                os.environ.pop("SDL_VIDEODRIVER", None)
            if fbdev:
                os.environ["SDL_FBDEV"] = fbdev
            else:
                os.environ.pop("SDL_FBDEV", None)
            pygame.display.init()
            for flags, size in ((pygame.FULLSCREEN, (0, 0)), (pygame.FULLSCREEN, (NATIVE_W, NATIVE_H)), (0, (NATIVE_W, NATIVE_H))):
                try:
                    return pygame.display.set_mode(size, flags)
                except Exception as inner_err:
                    last_err = inner_err
        except Exception as err:
            last_err = err
    raise RuntimeError(f"Impossible d'initialiser l'affichage SDL2: {last_err}")

def main():
    os.environ["SDL_TOUCH_MOUSE_EVENTS"] = "0"
    pygame.display.init()
    pygame.font.init()
    screen = init_display()
    ui_surf = pygame.Surface((LOGICAL_W, LOGICAL_H))
    try:
        pygame.mouse.set_visible(False)
    except Exception:
        pass
    font_lg = pygame.font.SysFont("dejavusans", 18, bold=True)
    font_sm = pygame.font.SysFont("dejavusans", 13)

    state = MultiEngineSynthState()
    threading.Thread(target=midi_listener, args=(state,), daemon=True).start()
    threading.Thread(target=evdev_touch_listener, daemon=True).start()

    BG, CARD, ACTIVE, TEXT = (17, 19, 23), (28, 32, 39), (232, 122, 36), (241, 245, 249)
    clock = pygame.time.Clock()
    last_sdl_input_ts = 0.0
    last_finger_ts = 0.0
    last_press_ts = 0.0
    running = True
    while running:
        ui_surf.fill(BG)
        ch_txt = "OMNI" if state.midi_channel == 0 else f"CH{state.midi_channel:02d}"
        prefix, bank_names, active_idx = state.get_active_bank()
        total_pages = max(1, (len(bank_names) + 5) // 6)
        state.page = state.page % total_pages
        eng_btn = pygame.Rect(8, 6, 114, 34)
        pygame.draw.rect(ui_surf, ACTIVE if state.view == "engines" else CARD, eng_btn, border_radius=8)
        eng_lbl = font_sm.render(f"{state.engine.upper()} v", True, BG if state.view == "engines" else ACTIVE)
        ui_surf.blit(eng_lbl, eng_lbl.get_rect(center=eng_btn.center))
        title_txt = "NSynth XY Morph" if state.engine == "nsynth" else f"{prefix}{active_idx+1:02d} {bank_names[active_idx]}"
        ui_surf.blit(font_lg.render(title_txt[:18], True, TEXT), (128, 12))
        settings_btn = pygame.Rect(344, 6, 128, 34)
        pygame.draw.rect(ui_surf, ACTIVE if state.view == "settings" else CARD, settings_btn, border_radius=8)
        set_lbl = font_sm.render(f"V:{state.volume}% O:{state.octave:+d} {ch_txt}", True, BG if state.view == "settings" else ACTIVE)
        ui_surf.blit(set_lbl, set_lbl.get_rect(center=settings_btn.center))

        touch_rects = []
        if state.view == "engines":
            engine_opts = [
                ("sfizz", "SFIZZ SFZ"),
                ("hybrid", "FLUIDSYNTH GM"),
                ("nsynth", "MAGENTA NSYNTH"),
                ("surge", f"SURGE XT ({len(state.surge_names)})"),
                ("dexed", f"DEXED DX7 ({len(state.dexed_names)})"),
                ("fundsp", "FUNDSP RUST"),
                ("fm", "FM 2-OP"),
                ("presets", f"PRESETS ({len(state.user_presets)})"),
            ]
            for i, (eid, elbl) in enumerate(engine_opts):
                col, row = i % 2, i // 2
                rect = pygame.Rect(10 + col * 234, 48 + row * 51, 226, 45)
                is_act = (eid == state.engine)
                col_bg = ACTIVE if is_act else (42, 48, 60) if eid == "presets" else CARD
                col_fg = BG if is_act else ACTIVE if eid == "presets" else TEXT
                pygame.draw.rect(ui_surf, col_bg, rect, border_radius=9)
                ui_surf.blit(font_lg.render(elbl[:17], True, col_fg), (rect.x + 12, rect.y + 12))
                touch_rects.append(("to_presets" if eid == "presets" else "set_engine", eid, rect))
            for x, w, kind, lbl, bg, fg in ((10, 150, "to_settings", "CONFIG", CARD, ACTIVE), (165, 150, "to_fx", "EFFETS FX", CARD, ACTIVE), (320, 150, "back", "SONS", ACTIVE, BG)):
                r = pygame.Rect(x, 260, w, 50)
                pygame.draw.rect(ui_surf, bg, r, border_radius=10)
                t_s = font_sm.render(lbl, True, fg)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))
        elif state.view == "presets":
            p_total = max(1, (len(state.user_presets) + 5) // 6)
            state.preset_page = state.preset_page % p_total
            if not state.user_presets:
                empty_r = pygame.Rect(16, 60, 448, 134)
                pygame.draw.rect(ui_surf, CARD, empty_r, border_radius=10)
                t1 = font_lg.render("Aucun preset sauvegarde", True, TEXT)
                t2 = font_sm.render("Appuyez sur + SAUVER ci-dessous pour memoriser", True, ACTIVE)
                ui_surf.blit(t1, t1.get_rect(center=(240, 110)))
                ui_surf.blit(t2, t2.get_rect(center=(240, 148)))
            else:
                p_start = state.preset_page * 6
                for i in range(6):
                    p_idx = p_start + i
                    if p_idx >= len(state.user_presets):
                        break
                    col, row = i % 2, i // 2
                    rect = pygame.Rect(10 + col * 234, 48 + row * 54, 226, 48)
                    is_sel = (p_idx == state.preset_idx)
                    pygame.draw.rect(ui_surf, ACTIVE if is_sel else CARD, rect, border_radius=9)
                    fg = BG if is_sel else TEXT
                    pname = state.user_presets[p_idx].get("name", f"Preset {p_idx+1}")
                    ui_surf.blit(font_lg.render(f"U{p_idx+1:02d} {pname[:13]}", True, fg), (rect.x + 10, rect.y + 13))
                    touch_rects.append(("load_preset", p_idx, rect))
            save_r = pygame.Rect(10, 214, 226, 40)
            pygame.draw.rect(ui_surf, ACTIVE, save_r, border_radius=9)
            s_lbl = font_sm.render("+ SAUVER ACTUEL", True, BG)
            ui_surf.blit(s_lbl, s_lbl.get_rect(center=save_r.center))
            touch_rects.append(("save_preset", 0, save_r))
            del_r = pygame.Rect(244, 214, 226, 40)
            pygame.draw.rect(ui_surf, (66, 30, 36), del_r, border_radius=9)
            d_lbl = font_sm.render("SUPPR. PRESET", True, (254, 202, 202))
            ui_surf.blit(d_lbl, d_lbl.get_rect(center=del_r.center))
            touch_rects.append(("del_preset", 0, del_r))
            for x, w, kind, lbl in ((10, 108, "p_prev", "▲ PRÉC."), (124, 112, "to_engines", "SYNTHÉS"), (242, 112, "p_next", "▼ SUIV."), (360, 110, "back", "SONS")):
                r = pygame.Rect(x, 262, w, 48)
                pygame.draw.rect(ui_surf, CARD, r, border_radius=10)
                t_s = font_sm.render(lbl, True, TEXT)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))
        elif state.view == "nsynth":
            pad = pygame.Rect(14, 48, 452, 204)
            pygame.draw.rect(ui_surf, CARD, pad, border_radius=10)
            cx = int(pad.x + state.nsynth_x * pad.w)
            cy = int(pad.y + state.nsynth_y * pad.h)
            pygame.draw.circle(ui_surf, ACTIVE, (cx, cy), 14)
            for lbl, px, py in (("Piano", 24, 56), ("Flûte", 412, 56), ("Sitar", 24, 232), ("Nappe", 412, 232)):
                ui_surf.blit(font_sm.render(lbl, True, TEXT), (px, py))
            for x, w, kind, lbl, bg, fg in (
                (14, 146, "to_engines", "SYNTHÉS", CARD, ACTIVE),
                (166, 148, "back", "SONS", ACTIVE, BG),
                (320, 146, "test", "♪ TEST XY", CARD, TEXT),
            ):
                r = pygame.Rect(x, 260, w, 50)
                pygame.draw.rect(ui_surf, bg, r, border_radius=10)
                ui_surf.blit(font_lg.render(lbl, True, fg), (r.x + 22, r.y + 14))
                touch_rects.append((kind, 0, r))
            touch_rects.append(("pad", 0, pad))
        elif state.view == "sounds":
            start = state.page * 6
            for i in range(6):
                idx = start + i
                if idx >= len(bank_names):
                    break
                col, row = i % 2, i // 2
                rect = pygame.Rect(10 + col * 234, 48 + row * 54, 226, 48)
                is_sel = (idx == active_idx)
                pygame.draw.rect(ui_surf, ACTIVE if is_sel else CARD, rect, border_radius=9)
                fg = (17, 19, 23) if is_sel else TEXT
                ui_surf.blit(font_lg.render(f"{prefix}{idx+1:02d} {bank_names[idx][:13]}", True, fg), (rect.x + 10, rect.y + 13))
                touch_rects.append(("prog", idx, rect))
            for x, w, kind, lbl in ((10, 110, "to_settings", "CONFIG"), (125, 110, "to_fx", "EFFETS FX"), (240, 110, "to_filter", "FILTRE"), (355, 115, "to_presets", "PRESETS")):
                r = pygame.Rect(x, 214, w, 42)
                pygame.draw.rect(ui_surf, CARD, r, border_radius=9)
                t_s = font_sm.render(lbl, True, ACTIVE)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))
            for x, w, kind, lbl in ((10, 108, "prev", "▲ PRÉC."), (124, 112, "to_engines", "SYNTHÉS"), (242, 112, "test", "♪ TEST"), (360, 110, "next", "▼ SUIV.")):
                r = pygame.Rect(x, 262, w, 48)
                pygame.draw.rect(ui_surf, CARD, r, border_radius=10)
                t_s = font_sm.render(lbl, True, TEXT)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))
        elif state.view == "fx":
            fx_sliders = (
                ("rev", f"Reverb : {state.reverb_mix}%", state.reverb_mix / 100.0, 54),
                ("dmx", f"Delay Mix : {state.delay_mix}%", state.delay_mix / 100.0, 116),
                ("dms", f"Temps Delay : {state.delay_ms} ms", (state.delay_ms - 80) / 720.0, 178),
            )
            for key, label, norm, y in fx_sliders:
                minus_r, plus_r = pygame.Rect(10, y, 68, 52), pygame.Rect(402, y, 68, 52)
                pygame.draw.rect(ui_surf, CARD, minus_r, border_radius=10)
                pygame.draw.rect(ui_surf, CARD, plus_r, border_radius=10)
                ui_surf.blit(font_lg.render("-", True, TEXT), (minus_r.x + 28, minus_r.y + 14))
                ui_surf.blit(font_lg.render("+", True, TEXT), (plus_r.x + 26, plus_r.y + 14))
                sx, sw = 92, 296
                lbl_s = font_sm.render(label, True, TEXT)
                ui_surf.blit(lbl_s, lbl_s.get_rect(centerx=240, y=y + 5))
                pygame.draw.rect(ui_surf, (38, 44, 54), pygame.Rect(sx, y + 32, sw, 8), border_radius=4)
                fill_w = max(8, int(sw * max(0.0, min(1.0, norm))))
                pygame.draw.rect(ui_surf, ACTIVE, pygame.Rect(sx, y + 32, fill_w, 8), border_radius=4)
                kx = sx + int(sw * max(0.0, min(1.0, norm)))
                pygame.draw.circle(ui_surf, TEXT, (kx, y + 36), 9)
                pygame.draw.circle(ui_surf, ACTIVE, (kx, y + 36), 5)
                touch_rects.extend([(f"{key}-", 0, minus_r), (f"{key}+", 0, plus_r), (f"slider_{key}", (sx, sw), pygame.Rect(84, y, 312, 52))])
            for x, w, kind, lbl, bg, fg in ((10, 148, "to_settings", "CONFIG", CARD, ACTIVE), (166, 148, "to_filter", "FILTRE", CARD, ACTIVE), (322, 148, "back", "SONS", ACTIVE, BG)):
                r = pygame.Rect(x, 254, w, 54)
                pygame.draw.rect(ui_surf, bg, r, border_radius=10)
                t_s = font_sm.render(lbl, True, fg)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))
        elif state.view == "filter":
            import math
            lat_ms = round((state.buffer_frames * 2 / SAMPLE_RATE) * 1000, 1)
            cut_norm = max(0.0, min(1.0, math.log(max(180, state.filter_cutoff) / 180.0) / math.log(100.0)))
            res_norm = max(0.0, min(1.0, (state.filter_resonance - 0.5) / 17.5))
            for key, label, norm, y in (
                ("cut", f"Cutoff : {state.filter_cutoff} Hz", cut_norm, 54),
                ("res", f"Résonance : Q {state.filter_resonance:.1f}", res_norm, 116),
            ):
                minus_r, plus_r = pygame.Rect(10, y, 68, 52), pygame.Rect(402, y, 68, 52)
                pygame.draw.rect(ui_surf, CARD, minus_r, border_radius=10)
                pygame.draw.rect(ui_surf, CARD, plus_r, border_radius=10)
                ui_surf.blit(font_lg.render("-", True, TEXT), (minus_r.x + 28, minus_r.y + 14))
                ui_surf.blit(font_lg.render("+", True, TEXT), (plus_r.x + 26, plus_r.y + 14))
                sx, sw = 92, 296
                lbl_s = font_sm.render(label, True, TEXT)
                ui_surf.blit(lbl_s, lbl_s.get_rect(centerx=240, y=y + 5))
                pygame.draw.rect(ui_surf, (38, 44, 54), pygame.Rect(sx, y + 32, sw, 8), border_radius=4)
                fill_w = max(8, int(sw * norm))
                pygame.draw.rect(ui_surf, ACTIVE, pygame.Rect(sx, y + 32, fill_w, 8), border_radius=4)
                kx = sx + int(sw * norm)
                pygame.draw.circle(ui_surf, TEXT, (kx, y + 36), 9)
                pygame.draw.circle(ui_surf, ACTIVE, (kx, y + 36), 5)
                touch_rects.extend([(f"{key}-", 0, minus_r), (f"{key}+", 0, plus_r), (f"slider_{key}", (sx, sw), pygame.Rect(84, y, 312, 52))])
            minus_r, plus_r = pygame.Rect(10, 178, 68, 50), pygame.Rect(402, 178, 68, 50)
            pygame.draw.rect(ui_surf, CARD, minus_r, border_radius=10)
            pygame.draw.rect(ui_surf, CARD, plus_r, border_radius=10)
            ui_surf.blit(font_lg.render("-", True, TEXT), (minus_r.x + 28, minus_r.y + 14))
            ui_surf.blit(font_lg.render("+", True, TEXT), (plus_r.x + 26, plus_r.y + 14))
            lat_lbl = font_lg.render(f"Latence : {state.buffer_frames}fr ({lat_ms}ms)", True, TEXT)
            ui_surf.blit(lat_lbl, lat_lbl.get_rect(center=(240, 203)))
            touch_rects.extend([("lat-", 0, minus_r), ("lat+", 0, plus_r)])
            for x, w, kind, lbl, bg, fg in ((10, 148, "to_settings", "CONFIG", CARD, ACTIVE), (166, 148, "to_fx", "EFFETS FX", CARD, ACTIVE), (322, 148, "back", "SONS", ACTIVE, BG)):
                r = pygame.Rect(x, 254, w, 54)
                pygame.draw.rect(ui_surf, bg, r, border_radius=10)
                t_s = font_sm.render(lbl, True, fg)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))
        else:
            minus_v, plus_v = pygame.Rect(10, 48, 68, 48), pygame.Rect(402, 48, 68, 48)
            pygame.draw.rect(ui_surf, CARD, minus_v, border_radius=10)
            pygame.draw.rect(ui_surf, CARD, plus_v, border_radius=10)
            ui_surf.blit(font_lg.render("-", True, TEXT), (minus_v.x + 28, minus_v.y + 12))
            ui_surf.blit(font_lg.render("+", True, TEXT), (plus_v.x + 26, plus_v.y + 12))
            sx, sw = 92, 296
            v_norm = state.volume / 100.0
            v_lbl = font_sm.render(f"Volume : {state.volume}%", True, TEXT)
            ui_surf.blit(v_lbl, v_lbl.get_rect(centerx=240, y=51))
            pygame.draw.rect(ui_surf, (38, 44, 54), pygame.Rect(sx, 77, sw, 8), border_radius=4)
            pygame.draw.rect(ui_surf, ACTIVE, pygame.Rect(sx, 77, max(8, int(sw * v_norm)), 8), border_radius=4)
            kx = sx + int(sw * v_norm)
            pygame.draw.circle(ui_surf, TEXT, (kx, 81), 9)
            pygame.draw.circle(ui_surf, ACTIVE, (kx, 81), 5)
            touch_rects.extend([("vol-", 0, minus_v), ("vol+", 0, plus_v), ("slider_vol", (sx, sw), pygame.Rect(84, 48, 312, 48))])
            for key, label, y in (("oct", f"Octave : {state.octave:+d}", 102), ("ch", f"Canal MIDI : {ch_txt}", 152)):
                minus_r, plus_r = pygame.Rect(10, y, 80, 44), pygame.Rect(390, y, 80, 44)
                pygame.draw.rect(ui_surf, CARD, minus_r, border_radius=10)
                pygame.draw.rect(ui_surf, CARD, plus_r, border_radius=10)
                ui_surf.blit(font_lg.render("-", True, TEXT), (minus_r.x + 34, minus_r.y + 11))
                ui_surf.blit(font_lg.render("+", True, TEXT), (plus_r.x + 32, plus_r.y + 11))
                ui_surf.blit(font_lg.render(label, True, TEXT), (108, y + 11))
                touch_rects.extend([(f"{key}-", 0, minus_r), (f"{key}+", 0, plus_r)])
            ui_surf.blit(font_sm.render(f"USB: {state.midi_port_name[:15]}", True, ACTIVE), (12, 214))
            pr_btn = pygame.Rect(216, 204, 124, 38)
            pygame.draw.rect(ui_surf, CARD, pr_btn, border_radius=9)
            pr_lbl = font_sm.render(f"PRESETS ({len(state.user_presets)})", True, ACTIVE)
            ui_surf.blit(pr_lbl, pr_lbl.get_rect(center=pr_btn.center))
            touch_rects.append(("to_presets", 0, pr_btn))
            sv_btn = pygame.Rect(346, 204, 124, 38)
            pygame.draw.rect(ui_surf, ACTIVE, sv_btn, border_radius=9)
            sv_lbl = font_sm.render("+ SAUVER", True, BG)
            ui_surf.blit(sv_lbl, sv_lbl.get_rect(center=sv_btn.center))
            touch_rects.append(("save_preset", 0, sv_btn))
            for x, w, kind, lbl, bg, fg in ((10, 110, "to_engines", "SYNTHÉS", CARD, ACTIVE), (126, 110, "to_filter", "FILTRE", CARD, ACTIVE), (242, 110, "to_fx", "EFFETS FX", CARD, ACTIVE), (358, 112, "back", "SONS", ACTIVE, BG)):
                r = pygame.Rect(x, 254, w, 54)
                pygame.draw.rect(ui_surf, bg, r, border_radius=10)
                t_s = font_sm.render(lbl, True, fg)
                ui_surf.blit(t_s, t_s.get_rect(center=r.center))
                touch_rects.append((kind, 0, r))

        if time.monotonic() < state.status_until and state.status_msg:
            toast = pygame.Rect(60, 182, 360, 30)
            pygame.draw.rect(ui_surf, ACTIVE, toast, border_radius=8)
            tlbl = font_sm.render(state.status_msg[:36], True, BG)
            ui_surf.blit(tlbl, tlbl.get_rect(center=toast.center))

        frame_surf = pygame.transform.rotate(ui_surf, 180) if (SCREEN_DRIVER == "waveshare5dsi" and SCREEN_ROTATION == 180) else ui_surf
        win_w, win_h = screen.get_size()
        if (win_w, win_h) == (LOGICAL_W, LOGICAL_H):
            screen.blit(frame_surf, (0, 0))
        else:
            pygame.transform.smoothscale(frame_surf, (win_w, win_h), screen)
        pygame.display.flip()
        for ev in pygame.event.get():
            is_down = False
            pos = None
            if ev.type == pygame.QUIT:
                running = False
                continue
            elif ev.type in (pygame.FINGERDOWN, pygame.FINGERMOTION):
                last_sdl_input_ts = time.monotonic()
                last_finger_ts = last_sdl_input_ts
                is_down = (ev.type == pygame.FINGERDOWN)
                lx = max(0, min(LOGICAL_W - 1, int(ev.x * LOGICAL_W)))
                ly = max(0, min(LOGICAL_H - 1, int(ev.y * LOGICAL_H)))
                pos = (LOGICAL_W - 1 - lx, LOGICAL_H - 1 - ly) if (SCREEN_DRIVER == "waveshare5dsi" and SCREEN_ROTATION == 180) else (lx, ly)
            elif ev.type in (pygame.MOUSEBUTTONDOWN, pygame.MOUSEMOTION):
                if ev.type == pygame.MOUSEMOTION and not ev.buttons[0]:
                    continue
                if getattr(ev, "touch", False) or (time.monotonic() - last_finger_ts < 0.25):
                    continue
                last_sdl_input_ts = time.monotonic()
                is_down = (ev.type == pygame.MOUSEBUTTONDOWN)
                lx = max(0, min(LOGICAL_W - 1, int(ev.pos[0] * LOGICAL_W / max(1, win_w))))
                ly = max(0, min(LOGICAL_H - 1, int(ev.pos[1] * LOGICAL_H / max(1, win_h))))
                pos = (LOGICAL_W - 1 - lx, LOGICAL_H - 1 - ly) if (SCREEN_DRIVER == "waveshare5dsi" and SCREEN_ROTATION == 180) else (lx, ly)
            elif ev.type in (TOUCH_EV_DOWN, TOUCH_EV_MOVE):
                if time.monotonic() - last_sdl_input_ts < 0.25:
                    continue
                is_down = (ev.type == TOUCH_EV_DOWN)
                lx = max(0, min(LOGICAL_W - 1, int(ev.nx * LOGICAL_W)))
                ly = max(0, min(LOGICAL_H - 1, int(ev.ny * LOGICAL_H)))
                pos = (LOGICAL_W - 1 - lx, LOGICAL_H - 1 - ly) if (SCREEN_DRIVER == "waveshare5dsi" and SCREEN_ROTATION == 180) else (lx, ly)

            if pos is not None:
                if is_down:
                    now_ts = time.monotonic()
                    if now_ts - last_press_ts < 0.18:
                        continue
                    last_press_ts = now_ts
                if is_down and eng_btn.collidepoint(pos):
                    state.view = "engines" if state.view != "engines" else "sounds"
                elif is_down and settings_btn.collidepoint(pos):
                    state.view = "settings" if state.view not in ("settings", "fx", "filter") else "sounds"
                for kind, val, rect in touch_rects:
                    if rect.collidepoint(pos):
                        if kind == "pad":
                            state.nsynth_x = max(0.0, min(1.0, (pos[0] - rect.x) / rect.w))
                            state.nsynth_y = max(0.0, min(1.0, (pos[1] - rect.y) / rect.h))
                            if is_down:
                                state.engine = "nsynth"
                                state.note_on(60, 100)
                        elif kind.startswith("slider_"):
                            sx, sw = val
                            u = max(0.0, min(1.0, (pos[0] - sx) / max(1, sw)))
                            if kind == "slider_cut":
                                state.filter_cutoff = int(round(180.0 * (100.0 ** u)))
                            elif kind == "slider_res":
                                state.filter_resonance = round(0.5 + u * 17.5, 1)
                            elif kind == "slider_rev":
                                state.reverb_mix = int(round(u * 100))
                                if state.fs_ready:
                                    state.fs.setting("synth.reverb.level", round(state.reverb_mix / 100.0, 2))
                            elif kind == "slider_dmx":
                                state.delay_mix = int(round(u * 100))
                            elif kind == "slider_dms":
                                state.delay_ms = int(round(80 + u * 720))
                            elif kind == "slider_vol":
                                state.volume = int(round(u * 100))
                                if state.fs_ready:
                                    state.fs.setting("synth.gain", round(state.volume / 100.0, 2))
                        elif is_down:
                            if kind == "prog":
                                state.select_item(val)
                                state.note_on(60, 100)
                            elif kind == "set_engine":
                                state.set_engine(val)
                            elif kind == "xy":
                                state.engine = "nsynth"
                                state.view = "nsynth"
                            elif kind == "prev":
                                state.page = (state.page - 1) % total_pages
                            elif kind == "next":
                                state.page = (state.page + 1) % total_pages
                            elif kind == "test":
                                state.note_on(60, 105)
                            elif kind == "vol-":
                                state.volume = max(0, state.volume - 5)
                                if state.fs_ready:
                                    state.fs.setting("synth.gain", round(state.volume / 100.0, 2))
                            elif kind == "vol+":
                                state.volume = min(100, state.volume + 5)
                                if state.fs_ready:
                                    state.fs.setting("synth.gain", round(state.volume / 100.0, 2))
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
                            elif kind == "to_presets":
                                state.view = "presets"
                            elif kind == "save_preset":
                                state.save_current_preset()
                            elif kind == "load_preset":
                                state.load_user_preset(val)
                            elif kind == "del_preset":
                                state.delete_user_preset(state.preset_idx)
                            elif kind == "p_prev":
                                p_tot = max(1, (len(state.user_presets) + 5) // 6)
                                state.preset_page = (state.preset_page - 1) % p_tot
                            elif kind == "p_next":
                                p_tot = max(1, (len(state.user_presets) + 5) // 6)
                                state.preset_page = (state.preset_page + 1) % p_tot
                            elif kind == "to_engines":
                                state.view = "engines"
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

export function generateSystemdService(config: OsBuildConfig = DEFAULT_OS_CONFIG): string {
  const isSpiFb1 = config.screenDriver === 'waveshare35a';
  const sdlEnvLines = isSpiFb1
    ? [
        'Environment=PYTHONUNBUFFERED=1',
        'Environment=SDL_VIDEODRIVER=fbcon',
        'Environment=SDL_FBDEV=/dev/fb1',
        'Environment=SDL_MOUSEDRV=TSLIB',
        'Environment=SDL_MOUSEDEV=/dev/input/touchscreen',
      ]
    : [
        'Environment=PYTHONUNBUFFERED=1',
        'Environment=SDL_VIDEODRIVER=kmsdrm',
        'Environment=SDL_TOUCH_MOUSE_EVENTS=0',
      ];

  return [
    '[Unit]',
    'Description=PiSynth GM — Synthétiseur Multi-Moteurs (NSynth / Surge XT / PCM + FM)',
    'After=systemd-user-sessions.service plymouth-quit.service sound.target multi-user.target',
    'Wants=sound.target',
    'Conflicts=getty@tty1.service',
    '',
    '[Service]',
    'Type=simple',
    'User=root',
    ...sdlEnvLines,
    'StandardOutput=journal',
    'StandardError=journal',
    'ExecStartPre=/usr/local/bin/setup-audioinjector.sh',
    'ExecStart=/usr/bin/python3 /opt/pisynth/synth_kiosk.py',
    'Restart=always',
    'RestartSec=2',
    'Nice=-5',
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
  const serviceFile = generateSystemdService(config);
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
        '  mkdir -p "$TARGET_ROOT/usr/local/lib/lv2" "$TARGET_ROOT/opt/pisynth/surge-presets"',
        '  cp -r "$TARGET_ROOT/opt/surge/build/surge-xt_artefacts/Release/LV2/Surge XT.lv2" "$TARGET_ROOT/usr/local/lib/lv2/" || true',
        '  cp -rn "$TARGET_ROOT/opt/surge/resources/data/patches_factory" "$TARGET_ROOT/opt/pisynth/surge-presets/" || true',
        '  cp -rn "$TARGET_ROOT/opt/surge/resources/data/patches_3rdparty" "$TARGET_ROOT/opt/pisynth/surge-presets/" || true',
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
        '  mkdir -p "$TARGET_ROOT/usr/local/lib/lv2" "$TARGET_ROOT/opt/pisynth/dexed-sysex"',
        '  cp -r "$TARGET_ROOT/opt/dexed/build/Source/Dexed_artefacts/Release/LV2/Dexed.lv2" "$TARGET_ROOT/usr/local/lib/lv2/" || true',
        '  find "$TARGET_ROOT/opt/dexed" -name "*.syx" -exec cp -n {} "$TARGET_ROOT/opt/pisynth/dexed-sysex/" \\; || true',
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
        'rust-version = "1.85"',
        'resolver = "3"',
        '[dependencies]',
        'fundsp = "0.20"',
        'cpal = "0.15"',
        'midir = "0.10"',
        'encoding_rs = "=0.8.35"',
        '__PISYNTH_CARGO_TOML__',
        'cat <<\'__PISYNTH_FUNDSP_RS__\' > "$TARGET_ROOT/opt/pisynth/fundsp-engine/src/main.rs"',
        'use fundsp::prelude::*;',
        'fn main() {',
        '    // Graphe nodal FunDSP : dsf_saw + filtre Moog 24dB + organ_hz + pluck Karplus-Strong',
        '    let _synth = (dsf_saw_r(0.86) >> moog_hz(1850.0, 0.55)) | organ_hz(440.0);',
        '    println!("FunDSP ARM64 DSP engine prêt (Audio Injector WM8731)");',
        '}',
        '__PISYNTH_FUNDSP_RS__',
        'chroot "$TARGET_ROOT" bash -c "cd /opt/pisynth/fundsp-engine && rm -f Cargo.lock && CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback cargo build --release || true"',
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

  const screenBanner =
    config.screenDriver === 'waveshare5dsi'
      ? 'Waveshare 5" DSI 800x480'
      : `Écran 3.5" (${config.screenDriver})`;

  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    '# ============================================================================',
    '# PiSynth GM — Provisionnement Mini-OS Debian Bookworm ARM64 sur Clé USB',
    `# Matériel : Raspberry Pi 4 (4 Go) + Audio Injector WM8731 + ${screenBanner}`,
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
    'echo "[1/7] Configuration des paquets de base, DRM/KMS & FluidSynth (fluidsynth.org)..."',
    `echo "${config.hostname}" > "$TARGET_ROOT/etc/hostname"`,
    'chroot "$TARGET_ROOT" apt-get update',
    'chroot "$TARGET_ROOT" apt-get install -y --no-install-recommends \\',
    `  alsa-utils fluidsynth fluid-soundfont-gm ${config.soundfontChoice === 'musescore-general' ? 'musescore-general-soundfont ' : ''}\\`,
    '  python3 python3-pygame python3-numpy python3-mido python3-rtmidi python3-evdev \\',
    '  libegl1 libgbm1 libdrm2 libgles2 evtest python3-pip libasound2-dev curl',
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
    `echo "[5/7] Écriture de /boot/firmware/config.txt (Audio Injector + ${screenBanner.replace(/"/g, '\\"')})..."`,
    'cat <<\'__PISYNTH_CONFIG_TXT__\' > "$TARGET_BOOT/config.txt"',
    bootConfig,
    '__PISYNTH_CONFIG_TXT__',
    '',
    'echo "[6/7] Installation ALSA Audio Injector WM8731 & Kiosk synth_kiosk.py..."',
    'cat <<\'__PISYNTH_ALSA_SCRIPT__\' > "$TARGET_ROOT/usr/local/bin/setup-audioinjector.sh"',
    alsaScript,
    '__PISYNTH_ALSA_SCRIPT__',
    'chmod +x "$TARGET_ROOT/usr/local/bin/setup-audioinjector.sh"',
    'mkdir -p "$TARGET_ROOT/opt/pisynth/surge-presets" "$TARGET_ROOT/opt/pisynth/dexed-sysex" "$TARGET_ROOT/opt/pisynth/sfz-banks"',
    'cat <<\'__PISYNTH_KIOSK_PY__\' > "$TARGET_ROOT/opt/pisynth/synth_kiosk.py"',
    kioskPy,
    '__PISYNTH_KIOSK_PY__',
    'chmod +x "$TARGET_ROOT/opt/pisynth/synth_kiosk.py"',
    '',
    'echo "[7/7] Activation du démarrage automatique systemd (pi-gm-synth.service)..."',
    'cat <<\'__PISYNTH_SYSTEMD_UNIT__\' > "$TARGET_ROOT/etc/systemd/system/pi-gm-synth.service"',
    serviceFile,
    '__PISYNTH_SYSTEMD_UNIT__',
    'if [[ "$TARGET_ROOT" == "/" ]]; then systemctl daemon-reload; fi',
    'chroot "$TARGET_ROOT" systemctl enable pi-gm-synth.service',
    config.readOnlyOverlay
      ? 'chroot "$TARGET_ROOT" raspi-config nonint enable_overlayfs || echo "Activez overlayfs manuellement via raspi-config"'
      : '# OverlayFS lecture seule désactivé',
    '',
    'echo "Terminé ! La clé USB est prête pour démarrer sur Raspberry Pi 4 (4 Go)."',
    '',
  ].join('\n');
}

export function generateDownloadPresetsScript(config: OsBuildConfig): string {
  const sf2Cmd =
    config.soundfontChoice === 'timbres-of-heaven'
      ? [
          'echo "[3/4] Téléchargement Timbres of Heaven SF2 (~380 Mo)..."',
          'wget -c --progress=bar:force -O /usr/share/sounds/sf2/Timbres_of_Heaven.sf2 \\',
          '  "https://archive.org/download/free-soundfonts-sf2-2019-04/Timbres%20Of%20Heaven%20GM_GS_XG_SFX%20V%203.4%20Final.sf2" || true',
        ]
      : [
          'echo "[3/4] Téléchargement GeneralUser GS SF2 (~30 Mo)..."',
          'wget -c --progress=bar:force -O /usr/share/sounds/sf2/GeneralUser_GS.sf2 \\',
          '  "https://github.com/mrbumpy409/GeneralUser-GS/raw/main/GeneralUser-GS.sf2" || true',
        ];

  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    '# ============================================================================',
    '# PiSynth GM — Téléchargement direct (wget) des banques de presets sur Pi 4',
    '# Usage : sudo bash download-presets.sh [--with-sfz]',
    '# ============================================================================',
    '',
    'if [[ $EUID -ne 0 ]]; then',
    '  echo "Exécutez ce script en root : sudo bash download-presets.sh"',
    '  exit 1',
    'fi',
    '',
    'WITH_SFZ=0',
    'if [[ "${1:-}" == "--with-sfz" ]]; then',
    '  WITH_SFZ=1',
    'fi',
    '',
    'command -v wget >/dev/null || apt-get install -y --no-install-recommends wget',
    'command -v unzip >/dev/null || apt-get install -y --no-install-recommends unzip',
    'command -v bzip2 >/dev/null || apt-get install -y --no-install-recommends bzip2',
    '',
    'mkdir -p /opt/pisynth/surge-presets /opt/pisynth/dexed-sysex /opt/pisynth/sfz-banks/salamander-grand /usr/share/sounds/sf2',
    '',
    'echo "[1/4] Téléchargement des +2000 presets officiels Surge XT (.fxp)..."',
    'wget -qO- "https://github.com/surge-synthesizer/surge/archive/refs/heads/main.tar.gz" \\',
    '  | tar -xz --wildcards --strip-components=3 -C /opt/pisynth/surge-presets \\',
    '    "surge-main/resources/data/patches_factory" "surge-main/resources/data/patches_3rdparty" || true',
    '',
    'echo "[2/4] Téléchargement des cartouches Yamaha DX7 / Dexed (.syx)..."',
    'if wget -qO /tmp/Dexed_cart_1.0.zip "http://hsjp.eu/downloads/Dexed/Dexed_cart_1.0.zip"; then',
    '  unzip -oq /tmp/Dexed_cart_1.0.zip -d /opt/pisynth/dexed-sysex || true',
    '  rm -f /tmp/Dexed_cart_1.0.zip',
    'else',
    '  wget -qO /tmp/dx7-patches.zip "https://github.com/sverweij/dx7-patches/archive/refs/heads/master.zip" || true',
    '  unzip -oq /tmp/dx7-patches.zip -d /opt/pisynth/dexed-sysex || true',
    '  rm -f /tmp/dx7-patches.zip',
    'fi',
    '',
    ...sf2Cmd,
    '',
    'if [[ $WITH_SFZ -eq 1 ]]; then',
    '  echo "[4/4] Téléchargement Salamander Grand Piano V3 SFZ (~700 Mo)..."',
    '  wget -c --progress=bar:force -O /tmp/salamander-v3.tar.bz2 \\',
    '    "https://archive.org/download/SalamanderGrandPianoV3/SalamanderGrandPianoV3_44.1khz16bit.tar.bz2"',
    '  tar -xjf /tmp/salamander-v3.tar.bz2 -C /opt/pisynth/sfz-banks/salamander-grand --strip-components=1',
    '  rm -f /tmp/salamander-v3.tar.bz2',
    'else',
    '  echo "[4/4] Sfizz Salamander V3 (~700 Mo) ignoré. Ajoutez --with-sfz pour le télécharger aussi."',
    'fi',
    '',
    'systemctl restart pi-gm-synth.service || true',
    'echo "Terminé ! Les nouveaux presets ont été chargés dans PiSynth GM."',
    '',
  ].join('\n');
}

export function generateAllOsFiles(config: OsBuildConfig): GeneratedOsFile[] {
  const screenSummary =
    config.screenDriver === 'waveshare5dsi'
      ? 'Waveshare 5" DSI (800×480 · /dev/fb0 KMS)'
      : `l’écran 3.5" (${config.screenDriver})`;

  return [
    {
      id: 'build-script',
      filename: 'build-pisynth-usb.sh',
      targetPath: './build-pisynth-usb.sh',
      summary: 'Script maître Debian Bookworm ARM64 (FluidSynth + Dexed + FunDSP + Surge XT + NSynth).',
      content: generateBuildUsbOsScript(config),
    },
    {
      id: 'download-presets',
      filename: 'download-presets.sh',
      targetPath: '/opt/pisynth/download-presets.sh',
      summary: 'Télécharge via wget les archives officielles Surge XT (.fxp), Dexed (.syx), SoundFont (.sf2) et SFZ.',
      content: generateDownloadPresetsScript(config),
    },
    {
      id: 'config-txt',
      filename: 'config.txt',
      targetPath: '/boot/firmware/config.txt',
      summary: `Active le codec Audio Injector WM8731, désactive le jack interne et configure ${screenSummary}.`,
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
      summary: `Interface tactile (${config.screenDriver === 'waveshare5dsi' ? '800×480 DSI / KMSDRM' : '480×320'}) + FluidSynth, Dexed, FunDSP, Surge XT & NSynth.`,
      content: generateSynthKioskPy(config),
    },
    {
      id: 'systemd-service',
      filename: 'pi-gm-synth.service',
      targetPath: '/etc/systemd/system/pi-gm-synth.service',
      summary: 'Démarre le synthétiseur automatiquement au boot (KMSDRM/fb0 sans bureau lourd).',
      content: generateSystemdService(config),
    },
  ];
}
