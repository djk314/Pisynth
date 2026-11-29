# PiSynth GM

**PiSynth GM** is a multi-engine General MIDI & studio synthesizer simulator paired with a **Debian Bookworm ARM64 USB Mini-OS generator** for **Raspberry Pi 4 (4 GB)**, **Audio Injector Stereo (`WM8731`)**, and **3.5-inch touchscreens (480×320)**.

It provides an interactive browser-based 3.5" touchscreen UI with real-time Web Audio / Web MIDI playback, plus downloadable configuration and provisioning scripts (`build-pisynth-usb.sh`, `config.txt`, `setup-audioinjector.sh`, `synth_kiosk.py`, `pi-gm-synth.service`) to boot directly into the kiosk synthesizer from a USB drive.

---

## Features

- **7 Synthesizer & Sampler Engines (Browser Simulator + Raspberry Pi 4 OS Target):**
  - **Sfizz SFZ Studio (`sfizz`)** — 18 multi-velocity acoustic studio banks (Salamander Grand C5, Steinway Model B 162, Intimate Felt Piano, Rhodes Mk1, Virtual Playing Orchestra Strings/Brass/Woodwinds, Upright Bass, Pipe Organ, Choir) with velocity-mapped harmonic brilliance, soundboard formant EQ, sympathetic string bloom, and Karplus-Strong physical plucking.
  - **FluidSynth GM (`hybrid` / `pcm`)** — 128 General MIDI instruments across 17 families (6-button paged touchscreen grid), paired with SoundFont selection (**Timbres of Heaven**, **Arachno SoundFont**, **MuseScore General**, **GeneralUser GS**, **FluidR3_GM**).
  - **Magenta NSynth (`nsynth`)** — 12 4-corner XY timbre-morphing banks with bilinear spectral/FM interpolation on a touch XY pad.
  - **Surge XT (`surge`)** — 36 DSP patches across 6 pages (unison oscillators, resonant filter envelopes, sub-oscillator, chorus, reverb).
  - **Dexed DX7 (`dexed`)** — 30 6-operator FM voices inspired by Yamaha DX7 factory ROM1A/ROM1B/ROM2A/ROM2B cartridges (Algorithms 1, 5, 16, 17, 32, Op6 feedback, LFO vibrato).
  - **FunDSP + awesome-synthesis (`fundsp`)** — 24 DSP graph patches across 4 pages (DSF bandlimited sawtooth, 24 dB/oct 4-pole Moog ladder with `tanh` saturation, drawbar organ, Karplus-Strong pluck, modal resonators, West-Coast wavefolder).
  - **Classic 2-Op FM (`fm`)** — Lightweight FM synthesis mode.
- **3.5" Touchscreen Kiosk UI (480×320):**
  - Large 2×3 sound selection buttons with Previous/Next paging and family cycling.
  - Dedicated **Settings** pages:
    - **General:** Master Volume, Octave Transpose (`-2` to `+2`), Incoming MIDI Channel (`1–16` or `OMNI`), and quick Engine Switcher.
    - **Filter & Latency:** Master Low-Pass Cutoff (`180 Hz – 18000 Hz`), Resonance (`Q 0.5 – 18.0`), and ALSA / WebAudio buffer size (`64 / 128 / 256 / 512 frames` with live latency readout in ms).
    - **Effects (FX):** Stereo Reverb mix, Stereo Feedback Delay mix, Delay time (`80 – 800 ms`), and Delay feedback.
  - Fullscreen 3.5" kiosk preview mode (`?kiosk=1` or **Plein écran 3.5"** button).
- **Web Audio & Web MIDI Auditioning:**
  - Live oscilloscope, clickable mini piano keyboard, AZERTY keyboard mapping (`Q`–`M` / `Z`–`P`), and USB MIDI controller input via Web MIDI API.
- **Debian Bookworm ARM64 USB OS Builder:**
  - Generates `build-pisynth-usb.sh`, `/boot/firmware/config.txt` (enabling `audioinjector-wm8731-audio` and Waveshare 3.5" / PiScreen / HDMI 3.5" display overlays), `/usr/local/bin/setup-audioinjector.sh` (unmuting `Output Mixer HiFi`), `/opt/pisynth/synth_kiosk.py`, and `pi-gm-synth.service` (`systemd` FIFO real-time priority, optional OverlayFS read-only USB protection).

---

## Quick Start (Web App)

### Prerequisites
- Node.js 20+ (or Bun)

### Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

### Build, Typecheck & Tests
```bash
npm run lint
npm run build
npx tsx --test src/lib/synth.test.ts
```

---

## Deploying to Raspberry Pi 4 (USB Boot)

1. Flash **Raspberry Pi OS Lite (64-bit / Bookworm)** onto a fast USB 3.0 drive using **Raspberry Pi Imager** (enable SSH/Wi-Fi if running headless). Ensure your Raspberry Pi 4 EEPROM supports USB boot (`BOOT_ORDER=0xf41`).
2. Configure your hardware options in the **Mini-OS USB** tab of the web app and download `build-pisynth-usb.sh`.
3. Boot the Raspberry Pi 4 from the USB drive, copy the script over SSH, and run it inside `tmux`:
   ```bash
   scp build-pisynth-usb.sh <user>@<pi-ip>:~/
   ssh <user>@<pi-ip>
   sudo apt update && sudo apt install -y tmux
   tmux
   sudo bash ~/build-pisynth-usb.sh / /boot/firmware
   ```
4. *(Optional)* Copy full external SoundFont (`.sf2`) or SFZ banks (`.sfz` + `.wav`) into `/usr/share/sounds/sf2/` and `/opt/pisynth/sfz-banks/`.
5. Reboot (`sudo reboot`). The Pi boots directly into the 3.5" touchscreen kiosk synthesizer with Audio Injector `WM8731` output enabled.

> **Updating later:** If **OverlayFS** read-only protection is enabled, disable it and reboot before applying updates (`sudo raspi-config nonint disable_overlayfs && sudo reboot`), update `/opt/pisynth/synth_kiosk.py` or packages, then re-enable OverlayFS.

---

## Sources & Credits

All hardware overlays, synthesis engines, sound libraries, and SoundFonts referenced or integrated in this project:

### Hardware & Embedded Linux
- **Raspberry Pi 4 Documentation (ARM64 & USB Boot):** https://www.raspberrypi.com/documentation/computers/raspberry-pi.html
- **Raspberry Pi OS Lite (Debian Bookworm ARM64):** https://www.raspberrypi.com/software/operating-systems/
- **Audio Injector Stereo Sound Card (`WM8731`):** https://archive.technic2radio.fr/audio-injector-carte-raspberry-pi/

### Synthesis & Sampler Engines
- **sfizz** (SFZ 2.0 disk-streaming sampler / `sfizz_jack`): https://github.com/sfztools/sfizz · https://sfz.tools/sfizz/
- **FluidSynth** (Real-time SoundFont 2/3 synthesizer): https://www.fluidsynth.org/ · https://github.com/FluidSynth/fluidsynth
- **Surge XT** (Open-source hybrid synthesizer LV2): https://github.com/surge-synthesizer/surge
- **Dexed** (Yamaha DX7 6-operator FM synthesizer LV2 & `.syx`): https://github.com/asb2m10/dexed
- **Magenta NSynth & Open NSynth Super** (Neural audio synthesis & 4-corner XY timbre interpolation): https://magenta.withgoogle.com/nsynth · https://github.com/googlecreativelab/open-nsynth-super
- **FunDSP** (Rust functional audio DSP graph library — `dsf_saw`, `moog_hz`, `organ_hz`, `pluck`, `resonator_hz`): https://github.com/SamiPerttu/fundsp
- **awesome-synthesis** (Synthesis techniques & West-Coast wavefolding reference): https://github.com/MikeMorenoDSP/awesome-synthesis

### SFZ Sample Libraries, SoundFonts & Preset References
- **Salamander Grand Piano V3** (16-velocity SFZ piano): https://sfzinstruments.github.io/pianos/salamander
- **Piano in 162** (Steinway Model B SFZ): https://ivyaudio.com/Piano-in-162
- **Virtual Playing Orchestra (VPO 3.0)** (Orchestral SFZ library): https://virtualplaying.com/virtual-playing-orchestra/
- **VSCO 2 Community Edition** (Chamber orchestra SFZ instruments): https://vis.versilstudios.com/vsco-community.html
- **Timbres of Heaven** (General MIDI SoundFont `.sf2`): https://midkar.com/soundfonts/
- **Arachno SoundFont** (General MIDI SoundFont `.sf2`): https://www.arachnosoft.com/main/soundfont.php
- **MuseScore General SoundFont** (`musescore-general-soundfont`): https://musescore.org/en/handbook/4/soundfonts-and-sfz-files
- **GeneralUser GS** (SoundFont `.sf2`): https://github.com/mrbumpy409/GeneralUser-GS
- **FluidR3_GM** (`fluid-soundfont-gm` Debian package): https://packages.debian.org/bookworm/fluid-soundfont-gm
- **Yamaha DX7 Factory ROM Patches (ROM1A / ROM1B / ROM2A / ROM2B):** https://homepages.abdn.ac.uk/d.j.benson/dx7/sysex-patches.html

### Runtime Libraries (Web & Pi Kiosk)
- **Web App:** React 19, Vite, TypeScript, Tailwind CSS, Lucide React, Web Audio API, Web MIDI API
- **Pi Kiosk (`synth_kiosk.py`):** Python 3, Pygame, NumPy, Mido, `python-rtmidi`, `pyfluidsynth`, `jalv`, JACK / ALSA
