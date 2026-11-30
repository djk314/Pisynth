import React, { useEffect, useState } from 'react';
import { Maximize2, Minimize2, Download } from 'lucide-react';
import { Touchscreen35 } from './components/Touchscreen35';
import { MiniKeyboard } from './components/MiniKeyboard';
import { DebianOsBuilder } from './components/DebianOsBuilder';
import { audioEngine, SynthPlaybackOptions } from './lib/audioEngine';
import {
  DEFAULT_OS_CONFIG,
  OsBuildConfig,
  generateBuildUsbOsScript,
} from './lib/debianOsGenerator';
import {
  DEXED_PATCHES,
  FUNDSP_PATCHES,
  GM_INSTRUMENTS,
  GmInstrument,
  NSYNTH_BANKS,
  SFIZZ_PATCHES,
  SURGE_PATCHES,
  SynthEngineMode,
  UserSynthPreset,
} from './lib/gmBank';
import {
  LatencyBufferFrames,
  MidiChannelSetting,
  computeAudioLatencyMs,
  formatMidiChannel,
  getDx7AlgorithmSpec,
  interpolateNsynthCorners,
} from './lib/synthMath';

type ActiveSection = 'synth' | 'os-builder';

export default function App() {
  const [section, setSection] = useState<ActiveSection>('synth');
  const [isKioskFullscreen, setIsKioskFullscreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('kiosk') === '1';
  });

  // État du synthétiseur multi-moteurs
  const [selectedProgram, setSelectedProgram] = useState<number>(1);
  const [volume, setVolume] = useState<number>(80);
  const [octave, setOctave] = useState<number>(0);
  const [midiChannel, setMidiChannel] = useState<MidiChannelSetting>(1);
  const [engineMode, setEngineMode] = useState<SynthEngineMode>('nsynth');
  const [familyId, setFamilyId] = useState<string>('all');
  const [page, setPage] = useState<number>(0);
  const [touchView, setTouchView] = useState<'sounds' | 'nsynth' | 'settings'>('nsynth');

  // Paramètres Sfizz SFZ, Magenta NSynth, Surge XT, Dexed DX7 & FunDSP
  const [sfizzPatchId, setSfizzPatchId] = useState<string>(SFIZZ_PATCHES[0].id);
  const [nsynthX, setNsynthX] = useState<number>(0.35);
  const [nsynthY, setNsynthY] = useState<number>(0.35);
  const [nsynthBankId, setNsynthBankId] = useState<string>(NSYNTH_BANKS[0].id);
  const [surgePatchId, setSurgePatchId] = useState<string>(SURGE_PATCHES[0].id);
  const [dexedPatchId, setDexedPatchId] = useState<string>(DEXED_PATCHES[0].id);
  const [fundspPatchId, setFundspPatchId] = useState<string>(FUNDSP_PATCHES[0].id);

  // Effets Master : Reverb & Delay + Filtre Master (Cutoff / Résonance)
  const [reverbMix, setReverbMix] = useState<number>(35);
  const [delayMix, setDelayMix] = useState<number>(20);
  const [delayMs, setDelayMs] = useState<number>(320);
  const [delayFeedback, setDelayFeedback] = useState<number>(35);
  const [filterCutoff, setFilterCutoff] = useState<number>(18000);
  const [filterResonance, setFilterResonance] = useState<number>(1.0);

  // Configuration Debian USB OS synchronisée
  const [osConfig, setOsConfig] = useState<OsBuildConfig>(DEFAULT_OS_CONFIG);

  // Presets utilisateur persistés localement
  const [userPresets, setUserPresets] = useState<UserSynthPreset[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('pisynth_user_presets_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('pisynth_user_presets_v1', JSON.stringify(userPresets));
    } catch {
      // Ignore storage quota errors
    }
  }, [userPresets]);

  const selectedInstrument =
    GM_INSTRUMENTS.find((i) => i.program === selectedProgram) ?? GM_INSTRUMENTS[0];

  const activeSfizzPatch =
    SFIZZ_PATCHES.find((p) => p.id === sfizzPatchId) ?? SFIZZ_PATCHES[0];

  const activeNsynthBank =
    NSYNTH_BANKS.find((b) => b.id === nsynthBankId) ?? NSYNTH_BANKS[0];

  const activeSurgePatch =
    SURGE_PATCHES.find((p) => p.id === surgePatchId) ?? SURGE_PATCHES[0];

  const activeDexedPatch =
    DEXED_PATCHES.find((p) => p.id === dexedPatchId) ?? DEXED_PATCHES[0];

  const activeFundspPatch =
    FUNDSP_PATCHES.find((p) => p.id === fundspPatchId) ?? FUNDSP_PATCHES[0];

  const blendedNsynth = interpolateNsynthCorners(nsynthX, nsynthY, activeNsynthBank.corners);

  useEffect(() => {
    audioEngine.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    audioEngine.setEffects({
      reverbMixPercent: reverbMix,
      delayMixPercent: delayMix,
      delayTimeMs: delayMs,
      delayFeedbackPercent: delayFeedback,
    });
  }, [reverbMix, delayMix, delayMs, delayFeedback]);

  useEffect(() => {
    audioEngine.setMasterFilter({
      cutoffHz: filterCutoff,
      resonance: filterResonance,
    });
  }, [filterCutoff, filterResonance]);

  useEffect(() => {
    audioEngine.setLatencyBuffer(osConfig.bufferFrames);
  }, [osConfig.bufferFrames]);

  const buildPlaybackOptions = (overrides?: Partial<SynthPlaybackOptions>): SynthPlaybackOptions => ({
    instrument: selectedInstrument,
    engineMode,
    octaveShift: octave,
    volumePercent: volume,
    nsynthX,
    nsynthY,
    nsynthBankId,
    surgePatchId,
    dexedPatchId,
    fundspPatchId,
    sfizzPatchId,
    ...overrides,
  });

  const handleSelectInstrument = (inst: GmInstrument) => {
    setSelectedProgram(inst.program);
    const isCustomEngine =
      engineMode === 'sfizz' ||
      engineMode === 'nsynth' ||
      engineMode === 'surge' ||
      engineMode === 'dexed' ||
      engineMode === 'fundsp';
    const modeToUse = isCustomEngine ? 'hybrid' : engineMode;
    if (isCustomEngine) {
      setEngineMode('hybrid');
    }
    audioEngine.noteOn(60, buildPlaybackOptions({ instrument: inst, engineMode: modeToUse, velocity: 102 }));
    setTimeout(() => audioEngine.noteOff(60), 360);
  };

  const handleSelectSfizzPatch = (id: string) => {
    setSfizzPatchId(id);
    setEngineMode('sfizz');
    audioEngine.playPreviewChord(buildPlaybackOptions({ engineMode: 'sfizz', sfizzPatchId: id }));
  };

  const handleSelectSurgePatch = (id: string) => {
    setSurgePatchId(id);
    setEngineMode('surge');
    audioEngine.playPreviewChord(buildPlaybackOptions({ engineMode: 'surge', surgePatchId: id }));
  };

  const handleSelectDexedPatch = (id: string) => {
    setDexedPatchId(id);
    setEngineMode('dexed');
    audioEngine.playPreviewChord(buildPlaybackOptions({ engineMode: 'dexed', dexedPatchId: id }));
  };

  const handleSelectFundspPatch = (id: string) => {
    setFundspPatchId(id);
    setEngineMode('fundsp');
    audioEngine.playPreviewChord(buildPlaybackOptions({ engineMode: 'fundsp', fundspPatchId: id }));
  };

  const handlePreviewSound = () => {
    audioEngine.playPreviewChord(buildPlaybackOptions());
  };

  const handleChangeNsynthXY = (x: number, y: number, triggerPreview = false) => {
    setNsynthX(x);
    setNsynthY(y);
    if (triggerPreview) {
      audioEngine.noteOn(60, buildPlaybackOptions({ engineMode: 'nsynth', nsynthX: x, nsynthY: y, velocity: 102 }));
      setTimeout(() => audioEngine.noteOff(60), 380);
    }
  };

  const handleChangeVolume = (nextVol: number) => {
    setVolume(nextVol);
    setOsConfig((prev) => ({ ...prev, defaultVolume: nextVol }));
  };

  const handleChangeOctave = (nextOct: number) => {
    setOctave(nextOct);
    setOsConfig((prev) => ({ ...prev, defaultOctave: nextOct }));
  };

  const handleChangeMidiChannel = (nextCh: MidiChannelSetting) => {
    setMidiChannel(nextCh);
    setOsConfig((prev) => ({ ...prev, defaultMidiChannel: nextCh }));
  };

  const handleChangeReverbMix = (next: number) => {
    setReverbMix(next);
    setOsConfig((prev) => ({ ...prev, defaultReverbMix: next }));
  };

  const handleChangeDelayMix = (next: number) => {
    setDelayMix(next);
    setOsConfig((prev) => ({ ...prev, defaultDelayMix: next }));
  };

  const handleChangeDelayMs = (next: number) => {
    setDelayMs(next);
    setOsConfig((prev) => ({ ...prev, defaultDelayMs: next }));
  };

  const handleChangeFilterCutoff = (nextHz: number) => {
    setFilterCutoff(nextHz);
    setOsConfig((prev) => ({ ...prev, defaultFilterCutoff: nextHz }));
  };

  const handleChangeFilterResonance = (nextQ: number) => {
    setFilterResonance(nextQ);
    setOsConfig((prev) => ({ ...prev, defaultFilterResonance: nextQ }));
  };

  const handleChangeBufferFrames = (nextFrames: LatencyBufferFrames) => {
    setOsConfig((prev) => ({ ...prev, bufferFrames: nextFrames }));
  };

  const handleChangeEngineMode = (nextMode: SynthEngineMode) => {
    const bankGroup = (mode: SynthEngineMode) =>
      mode === 'sfizz' || mode === 'surge' || mode === 'dexed' || mode === 'fundsp' ? mode : 'gm';
    const switchingBank = bankGroup(nextMode) !== bankGroup(engineMode);
    setEngineMode(nextMode);
    setOsConfig((prev) => ({ ...prev, defaultEngine: nextMode }));
    if (switchingBank) {
      setPage(0);
    }
    if (nextMode === 'nsynth') {
      setTouchView('nsynth');
    } else if (touchView === 'nsynth') {
      setTouchView('sounds');
    }
  };

  const handleSaveUserPreset = (customName?: string) => {
    const activeSoundLabel =
      engineMode === 'sfizz'
        ? activeSfizzPatch.name
        : engineMode === 'surge'
          ? activeSurgePatch.name
          : engineMode === 'dexed'
            ? activeDexedPatch.name
            : engineMode === 'fundsp'
              ? activeFundspPatch.name
              : engineMode === 'nsynth'
                ? activeNsynthBank.name
                : selectedInstrument.name;
    const prefix = engineMode.slice(0, 2).toUpperCase();
    const name = (customName && customName.trim()) || `${prefix} ${activeSoundLabel}`.slice(0, 22);
    const nextPreset: UserSynthPreset = {
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      engineMode,
      selectedProgram,
      sfizzPatchId,
      surgePatchId,
      dexedPatchId,
      fundspPatchId,
      nsynthBankId,
      nsynthX,
      nsynthY,
      volume,
      octave,
      midiChannel,
      reverbMix,
      delayMix,
      delayMs,
      delayFeedback,
      filterCutoff,
      filterResonance,
    };
    setUserPresets((prev) => [...prev, nextPreset]);
  };

  const handleLoadUserPreset = (preset: UserSynthPreset) => {
    setEngineMode(preset.engineMode);
    setSelectedProgram(preset.selectedProgram);
    setSfizzPatchId(preset.sfizzPatchId);
    setSurgePatchId(preset.surgePatchId);
    setDexedPatchId(preset.dexedPatchId);
    setFundspPatchId(preset.fundspPatchId);
    setNsynthBankId(preset.nsynthBankId);
    setNsynthX(preset.nsynthX);
    setNsynthY(preset.nsynthY);
    setVolume(preset.volume);
    setOctave(preset.octave);
    setMidiChannel(preset.midiChannel);
    setReverbMix(preset.reverbMix);
    setDelayMix(preset.delayMix);
    setDelayMs(preset.delayMs);
    setDelayFeedback(preset.delayFeedback);
    setFilterCutoff(preset.filterCutoff);
    setFilterResonance(preset.filterResonance);
    setPage(0);
    setTouchView(preset.engineMode === 'nsynth' ? 'nsynth' : 'sounds');

    const inst = GM_INSTRUMENTS.find((i) => i.program === preset.selectedProgram) ?? selectedInstrument;
    audioEngine.playPreviewChord({
      instrument: inst,
      engineMode: preset.engineMode,
      octaveShift: preset.octave,
      volumePercent: preset.volume,
      nsynthX: preset.nsynthX,
      nsynthY: preset.nsynthY,
      nsynthBankId: preset.nsynthBankId,
      surgePatchId: preset.surgePatchId,
      dexedPatchId: preset.dexedPatchId,
      fundspPatchId: preset.fundspPatchId,
      sfizzPatchId: preset.sfizzPatchId,
    });
  };

  const handleDeleteUserPreset = (id: string) => {
    setUserPresets((prev) => prev.filter((p) => p.id !== id));
  };

  const handleDownloadInstaller = () => {
    const content = generateBuildUsbOsScript(osConfig);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'build-pisynth-usb.sh';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (isKioskFullscreen) {
    return (
      <main className="min-h-screen bg-[#090B0E] flex flex-col items-center justify-center p-4 gap-4">
        <Touchscreen35
          selectedProgram={selectedProgram}
          onSelectInstrument={handleSelectInstrument}
          onPreviewSound={handlePreviewSound}
          volume={volume}
          onChangeVolume={handleChangeVolume}
          octave={octave}
          onChangeOctave={handleChangeOctave}
          midiChannel={midiChannel}
          onChangeMidiChannel={handleChangeMidiChannel}
          engineMode={engineMode}
          onChangeEngineMode={handleChangeEngineMode}
          familyId={familyId}
          onChangeFamilyId={setFamilyId}
          page={page}
          onChangePage={setPage}
          view={touchView}
          onChangeView={setTouchView}
          nsynthX={nsynthX}
          nsynthY={nsynthY}
          onChangeNsynthXY={handleChangeNsynthXY}
          nsynthBankId={nsynthBankId}
          onChangeNsynthBankId={setNsynthBankId}
          surgePatchId={surgePatchId}
          onSelectSurgePatch={handleSelectSurgePatch}
          dexedPatchId={dexedPatchId}
          onSelectDexedPatch={handleSelectDexedPatch}
          fundspPatchId={fundspPatchId}
          onSelectFundspPatch={handleSelectFundspPatch}
          sfizzPatchId={sfizzPatchId}
          onSelectSfizzPatch={handleSelectSfizzPatch}
          reverbMix={reverbMix}
          onChangeReverbMix={handleChangeReverbMix}
          delayMix={delayMix}
          onChangeDelayMix={handleChangeDelayMix}
          delayMs={delayMs}
          onChangeDelayMs={handleChangeDelayMs}
          delayFeedback={delayFeedback}
          onChangeDelayFeedback={setDelayFeedback}
          filterCutoff={filterCutoff}
          onChangeFilterCutoff={handleChangeFilterCutoff}
          filterResonance={filterResonance}
          onChangeFilterResonance={handleChangeFilterResonance}
          bufferFrames={osConfig.bufferFrames}
          sampleRate={osConfig.sampleRate}
          onChangeBufferFrames={handleChangeBufferFrames}
          userPresets={userPresets}
          onSaveUserPreset={handleSaveUserPreset}
          onLoadUserPreset={handleLoadUserPreset}
          onDeleteUserPreset={handleDeleteUserPreset}
          isFullscreen
        />
        <button
          type="button"
          onClick={() => setIsKioskFullscreen(false)}
          className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1A1D24] hover:bg-[#232833] border border-slate-700 text-sm font-medium text-slate-200 flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Minimize2 className="w-4 h-4 text-amber-400" />
          <span>Quitter le mode écran 3.5&quot;</span>
        </button>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#111317] text-slate-100 flex flex-col">
      {/* Top Bar Contract : 3 zones strictes */}
      <header className="border-b border-slate-800/90 bg-[#14171D]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setSection('synth');
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            PiSynth GM
          </a>

          <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium">
            <button
              type="button"
              onClick={() => setSection('synth')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'synth'
                  ? 'border-amber-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Tactile 3.5&quot;
            </button>
            <button
              type="button"
              onClick={() => setSection('os-builder')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'os-builder'
                  ? 'border-amber-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Mini-OS USB
            </button>
          </nav>

          <div className="shrink-0">
            {section === 'synth' ? (
              <button
                type="button"
                onClick={() => setIsKioskFullscreen(true)}
                className="min-h-[40px] px-3 sm:px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold flex items-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Plein écran 3.5&quot;</span>
                <span className="sm:hidden">Kiosk</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleDownloadInstaller}
                className="min-h-[40px] px-3 sm:px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold flex items-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Script USB (.sh)</span>
                <span className="sm:hidden">.sh</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {section === 'synth' ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight text-balance">
                  Synthétiseur Multi-Moteurs sur Raspberry Pi 4
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  Sfizz SFZ Studio · FluidSynth GM · Dexed DX7 · FunDSP · Surge XT · NSynth XY · WM8731
                </p>
              </div>
              <div className="font-mono text-xs text-slate-400 flex items-center gap-3">
                <span>128 sons GM</span>
                <span aria-hidden="true">·</span>
                <span>
                  {osConfig.sampleRate} Hz / {osConfig.bufferFrames} fr (
                  {computeAudioLatencyMs(osConfig.bufferFrames, osConfig.sampleRate)} ms)
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatMidiChannel(midiChannel)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Colonne gauche : Écran tactile 3.5" */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400 px-0.5">
                  <span className="font-medium text-slate-300">
                    {osConfig.screenDriver === 'waveshare5dsi'
                      ? 'Affichage tactile 5" DSI (800×480)'
                      : 'Affichage tactile 3.5" (480×320)'}
                  </span>
                  <span className="font-mono">
                    {osConfig.screenDriver} · {osConfig.screenRotation}°
                  </span>
                </div>

                <Touchscreen35
                  selectedProgram={selectedProgram}
                  onSelectInstrument={handleSelectInstrument}
                  onPreviewSound={handlePreviewSound}
                  volume={volume}
                  onChangeVolume={handleChangeVolume}
                  octave={octave}
                  onChangeOctave={handleChangeOctave}
                  midiChannel={midiChannel}
                  onChangeMidiChannel={handleChangeMidiChannel}
                  engineMode={engineMode}
                  onChangeEngineMode={handleChangeEngineMode}
                  familyId={familyId}
                  onChangeFamilyId={setFamilyId}
                  page={page}
                  onChangePage={setPage}
                  view={touchView}
                  onChangeView={setTouchView}
                  nsynthX={nsynthX}
                  nsynthY={nsynthY}
                  onChangeNsynthXY={handleChangeNsynthXY}
                  nsynthBankId={nsynthBankId}
                  onChangeNsynthBankId={setNsynthBankId}
                  surgePatchId={surgePatchId}
                  onSelectSurgePatch={handleSelectSurgePatch}
                  dexedPatchId={dexedPatchId}
                  onSelectDexedPatch={handleSelectDexedPatch}
                  fundspPatchId={fundspPatchId}
                  onSelectFundspPatch={handleSelectFundspPatch}
                  sfizzPatchId={sfizzPatchId}
                  onSelectSfizzPatch={handleSelectSfizzPatch}
                  reverbMix={reverbMix}
                  onChangeReverbMix={handleChangeReverbMix}
                  delayMix={delayMix}
                  onChangeDelayMix={handleChangeDelayMix}
                  delayMs={delayMs}
                  onChangeDelayMs={handleChangeDelayMs}
                  delayFeedback={delayFeedback}
                  onChangeDelayFeedback={setDelayFeedback}
                  filterCutoff={filterCutoff}
                  onChangeFilterCutoff={handleChangeFilterCutoff}
                  filterResonance={filterResonance}
                  onChangeFilterResonance={handleChangeFilterResonance}
                  bufferFrames={osConfig.bufferFrames}
                  sampleRate={osConfig.sampleRate}
                  onChangeBufferFrames={handleChangeBufferFrames}
                  userPresets={userPresets}
                  onSaveUserPreset={handleSaveUserPreset}
                  onLoadUserPreset={handleLoadUserPreset}
                  onDeleteUserPreset={handleDeleteUserPreset}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-400 border-t border-slate-800/70">
                  <span>
                    Raspberry Pi 4 (4 Go) · Boot USB Debian Bookworm · Audio Injector WM8731
                  </span>
                  <button
                    type="button"
                    onClick={() => setSection('os-builder')}
                    className="font-medium text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
                  >
                    Configurer le Mini-OS USB →
                  </button>
                </div>
              </div>

              {/* Colonne droite : Sélecteur de moteur & Clavier */}
              <div className="lg:col-span-5 space-y-5">
                <div className="bg-[#161920] border border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <h2 className="font-display text-base font-semibold text-white">
                      Moteur de Synthèse Actif
                    </h2>
                    <span className="font-mono text-xs text-amber-400">
                      {engineMode === 'sfizz'
                        ? `Sfizz SFZ · ${activeSfizzPatch.velocityLayers} Vel`
                        : engineMode === 'nsynth'
                          ? 'NSynth XY'
                          : engineMode === 'surge'
                            ? 'Surge XT'
                            : engineMode === 'dexed'
                              ? `Dexed ALG ${String(activeDexedPatch.algorithm).padStart(2, '0')}`
                              : engineMode === 'fundsp'
                                ? 'FunDSP'
                                : `#${String(selectedInstrument.program).padStart(3, '0')}`}
                    </span>
                  </div>

                  {/* Moteur Ultra-Réaliste mis en avant + grille 2x3 des autres moteurs */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => handleChangeEngineMode('sfizz')}
                      className={`w-full min-h-[52px] px-3 py-2.5 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        engineMode === 'sfizz'
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-[#101318] hover:bg-[#1C2029] text-slate-100 border-amber-500/40'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          Sfizz SFZ Studio · Ultra-Réaliste
                        </div>
                        <div
                          className={`text-[11px] font-mono truncate ${
                            engineMode === 'sfizz' ? 'text-slate-900/80' : 'text-slate-400'
                          }`}
                        >
                          Salamander Grand C5 · Steinway 162 · VPO 3.0 (18 banques)
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                          engineMode === 'sfizz'
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        16-VEL SFZ
                      </span>
                    </button>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'nsynth', title: 'Magenta NSynth', desc: '12 banques XY' },
                          { id: 'surge', title: 'Surge XT', desc: '36 presets DSP' },
                          { id: 'dexed', title: 'Dexed DX7', desc: '30 voix ROM' },
                          { id: 'fundsp', title: 'FunDSP', desc: '24 graphes DSP' },
                          { id: 'hybrid', title: 'FluidSynth GM', desc: '128 sons SF2' },
                          { id: 'fm', title: 'FM 2-Op', desc: 'Classique' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleChangeEngineMode(m.id)}
                          className={`min-h-[52px] p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            engineMode === m.id
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-[#101318] hover:bg-[#1C2029] text-slate-200 border-slate-800'
                          }`}
                        >
                          <div className="text-xs font-semibold truncate">{m.title}</div>
                          <div
                            className={`text-[11px] font-mono truncate ${
                              engineMode === m.id ? 'text-slate-900/80' : 'text-slate-400'
                            }`}
                          >
                            {m.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Détails contextuels selon le moteur actif */}
                  {engineMode === 'sfizz' ? (
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs pt-1">
                      <div>
                        <dt className="text-slate-400">Bibliothèque SFZ</dt>
                        <dd className="font-mono text-slate-100 mt-0.5 truncate">
                          {activeSfizzPatch.library}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Couches &amp; Résonance</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {activeSfizzPatch.velocityLayers} vel · Sympath. {Math.round(activeSfizzPatch.sympatheticResonance * 100)}%
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Corps Acoustique</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {activeSfizzPatch.soundboardFreqHz} Hz (+{activeSfizzPatch.soundboardGainDb} dB) · {activeSfizzPatch.unisonStrings}× cordes
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Réglages courants</dt>
                        <dd className="font-mono text-amber-400 mt-0.5">
                          Vol {volume}% · Oct {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
                        </dd>
                      </div>
                    </dl>
                  ) : engineMode === 'nsynth' ? (
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs pt-1">
                      <div>
                        <dt className="text-slate-400">Interpolation XY</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          X {Math.round(nsynthX * 100)}% · Y {Math.round(nsynthY * 100)}%
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Filtre Neural Formant</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {Math.round(blendedNsynth.filterCutoffHz)} Hz (Q {blendedNsynth.filterQ.toFixed(1)})
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Banque Active</dt>
                        <dd className="font-mono text-slate-100 mt-0.5 truncate">
                          {activeNsynthBank.name}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Réglages courants</dt>
                        <dd className="font-mono text-amber-400 mt-0.5">
                          Vol {volume}% · Oct {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
                        </dd>
                      </div>
                    </dl>
                  ) : engineMode === 'surge' ? (
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs pt-1">
                      <div>
                        <dt className="text-slate-400">Oscillateurs Surge</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {activeSurgePatch.unisonVoices}× {activeSurgePatch.waveform} (±{activeSurgePatch.unisonDetuneCents}c)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Filtre Passe-Bas</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {activeSurgePatch.cutoffHz} Hz (Q {activeSurgePatch.resonance})
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Effets DSP</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          Chorus {Math.round(activeSurgePatch.chorusMix * 100)}% · Reverb {Math.round(activeSurgePatch.reverbMix * 100)}%
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Réglages courants</dt>
                        <dd className="font-mono text-amber-400 mt-0.5">
                          Vol {volume}% · Oct {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
                        </dd>
                      </div>
                    </dl>
                  ) : engineMode === 'dexed' ? (
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs pt-1">
                      <div>
                        <dt className="text-slate-400">Topologie DX7 6-Op</dt>
                        <dd className="font-mono text-slate-100 mt-0.5 truncate">
                          {getDx7AlgorithmSpec(activeDexedPatch.algorithm).routingLabel}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Feedback Op6 & LFO</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          FB {activeDexedPatch.feedback}/7 · LFO {activeDexedPatch.lfoRateHz} Hz
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Ratios Opérateurs</dt>
                        <dd className="font-mono text-slate-100 mt-0.5 truncate">
                          {activeDexedPatch.operators.map((o) => o.ratio).join(' : ')}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Réglages courants</dt>
                        <dd className="font-mono text-amber-400 mt-0.5">
                          Vol {volume}% · Oct {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
                        </dd>
                      </div>
                    </dl>
                  ) : engineMode === 'fundsp' ? (
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs pt-1">
                      <div>
                        <dt className="text-slate-400">Graphe Nodal FunDSP</dt>
                        <dd className="font-mono text-slate-100 mt-0.5 truncate">
                          {activeFundspPatch.graphFormula}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Filtre Moog 24 dB/oct</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {activeFundspPatch.cutoffHz} Hz (Res {Math.round(activeFundspPatch.resonance * 100)}%)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Topologie DSP</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {activeFundspPatch.topology}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Réglages courants</dt>
                        <dd className="font-mono text-amber-400 mt-0.5">
                          Vol {volume}% · Oct {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs pt-1">
                      <div>
                        <dt className="text-slate-400">FluidSynth 2.x (RPi 4)</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          4 cœurs · 128 voix · {osConfig.soundfontChoice}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Filtre & Ratio FM</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {selectedInstrument.filterCutoffHz} Hz · {selectedInstrument.fmRatio.toFixed(2)}×
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Sortie Audio Injector</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          WM8731 · Output Mixer HiFi
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Réglages courants</dt>
                        <dd className="font-mono text-amber-400 mt-0.5">
                          Vol {volume}% · Oct {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
                        </dd>
                      </div>
                    </dl>
                  )}
                </div>

                <MiniKeyboard
                  instrument={selectedInstrument}
                  engineMode={engineMode}
                  octave={octave}
                  volume={volume}
                  midiChannel={midiChannel}
                  nsynthX={nsynthX}
                  nsynthY={nsynthY}
                  nsynthBankId={nsynthBankId}
                  surgePatchId={surgePatchId}
                  dexedPatchId={dexedPatchId}
                  fundspPatchId={fundspPatchId}
                  sfizzPatchId={sfizzPatchId}
                  onProgramChangeFromMidi={(prog) => {
                    const found = GM_INSTRUMENTS.find((i) => i.program === prog);
                    if (found) setSelectedProgram(found.program);
                  }}
                />
              </div>
            </div>
          </div>
        ) : (
          <DebianOsBuilder config={osConfig} onChangeConfig={setOsConfig} />
        )}
      </main>
    </div>
  );
}
