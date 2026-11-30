import React, { useRef, useState } from 'react';
import { ChevronUp, ChevronDown, SlidersHorizontal, Volume2, ArrowLeft, Sparkles, BookmarkPlus, Trash2 } from 'lucide-react';
import {
  DEXED_PATCHES,
  FUNDSP_PATCHES,
  GM_FAMILIES,
  GmInstrument,
  NSYNTH_BANKS,
  SFIZZ_PATCHES,
  SURGE_PATCHES,
  SynthEngineMode,
  UserSynthPreset,
  filterInstrumentsByFamily,
  formatProgramNumber,
  getPageCount,
  getPagedInstruments,
} from '../lib/gmBank';
import {
  LatencyBufferFrames,
  MAX_DELAY_FEEDBACK,
  MAX_DELAY_MS,
  MAX_EFFECT_MIX,
  MAX_FILTER_CUTOFF_HZ,
  MAX_FILTER_RESONANCE,
  MAX_OCTAVE,
  MAX_VOLUME,
  MIN_DELAY_FEEDBACK,
  MIN_DELAY_MS,
  MIN_EFFECT_MIX,
  MIN_FILTER_CUTOFF_HZ,
  MIN_FILTER_RESONANCE,
  MIN_OCTAVE,
  MIN_VOLUME,
  MidiChannelSetting,
  clampFilterCutoffHz,
  clampFilterResonance,
  clampUnit,
  computeAudioLatencyMs,
  cycleBufferFrames,
  cycleMidiChannel,
  formatMidiChannel,
  interpolateNsynthCorners,
  stepFilterCutoffHz,
} from '../lib/synthMath';

export interface Touchscreen35Props {
  selectedProgram: number;
  onSelectInstrument: (inst: GmInstrument) => void;
  onPreviewSound: () => void;
  volume: number;
  onChangeVolume: (vol: number) => void;
  octave: number;
  onChangeOctave: (oct: number) => void;
  midiChannel: MidiChannelSetting;
  onChangeMidiChannel: (ch: MidiChannelSetting) => void;
  engineMode: SynthEngineMode;
  onChangeEngineMode: (mode: SynthEngineMode) => void;
  familyId: string;
  onChangeFamilyId: (familyId: string) => void;
  page: number;
  onChangePage: (page: number) => void;
  view: 'sounds' | 'nsynth' | 'settings';
  onChangeView: (view: 'sounds' | 'nsynth' | 'settings') => void;
  nsynthX: number;
  nsynthY: number;
  onChangeNsynthXY: (x: number, y: number, triggerPreview?: boolean) => void;
  nsynthBankId: string;
  onChangeNsynthBankId: (id: string) => void;
  surgePatchId: string;
  onSelectSurgePatch: (id: string) => void;
  dexedPatchId: string;
  onSelectDexedPatch: (id: string) => void;
  fundspPatchId: string;
  onSelectFundspPatch: (id: string) => void;
  sfizzPatchId: string;
  onSelectSfizzPatch: (id: string) => void;
  reverbMix: number;
  onChangeReverbMix: (val: number) => void;
  delayMix: number;
  onChangeDelayMix: (val: number) => void;
  delayMs: number;
  onChangeDelayMs: (val: number) => void;
  delayFeedback: number;
  onChangeDelayFeedback: (val: number) => void;
  filterCutoff: number;
  onChangeFilterCutoff: (hz: number) => void;
  filterResonance: number;
  onChangeFilterResonance: (q: number) => void;
  bufferFrames: LatencyBufferFrames;
  sampleRate: 44100 | 48000;
  onChangeBufferFrames: (frames: LatencyBufferFrames) => void;
  userPresets: UserSynthPreset[];
  onSaveUserPreset: (customName?: string) => void;
  onLoadUserPreset: (preset: UserSynthPreset) => void;
  onDeleteUserPreset: (id: string) => void;
  isFullscreen?: boolean;
}

const PAGE_SIZE = 6;

export const Touchscreen35: React.FC<Touchscreen35Props> = ({
  selectedProgram,
  onSelectInstrument,
  onPreviewSound,
  volume,
  onChangeVolume,
  octave,
  onChangeOctave,
  midiChannel,
  onChangeMidiChannel,
  engineMode,
  onChangeEngineMode,
  familyId,
  onChangeFamilyId,
  page,
  onChangePage,
  view,
  onChangeView,
  nsynthX,
  nsynthY,
  onChangeNsynthXY,
  nsynthBankId,
  onChangeNsynthBankId,
  surgePatchId,
  onSelectSurgePatch,
  dexedPatchId,
  onSelectDexedPatch,
  fundspPatchId,
  onSelectFundspPatch,
  sfizzPatchId,
  onSelectSfizzPatch,
  reverbMix,
  onChangeReverbMix,
  delayMix,
  onChangeDelayMix,
  delayMs,
  onChangeDelayMs,
  delayFeedback,
  onChangeDelayFeedback,
  filterCutoff,
  onChangeFilterCutoff,
  filterResonance,
  onChangeFilterResonance,
  bufferFrames,
  sampleRate,
  onChangeBufferFrames,
  userPresets,
  onSaveUserPreset,
  onLoadUserPreset,
  onDeleteUserPreset,
  isFullscreen = false,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'engines' | 'presets' | 'filter' | 'effects'>('general');
  const [presetNameInput, setPresetNameInput] = useState('');
  const [presetToast, setPresetToast] = useState<string | null>(null);
  const openSettingsTab = (tab: 'general' | 'engines' | 'presets' | 'filter' | 'effects') => {
    setSettingsTab(tab);
    onChangeView('settings');
  };
  const triggerSavePreset = () => {
    onSaveUserPreset(presetNameInput);
    setPresetNameInput('');
    setPresetToast('Preset sauvegardé');
    setTimeout(() => setPresetToast(null), 1600);
  };

  const filteredInstruments = filterInstrumentsByFamily(familyId);
  const isSfizz = engineMode === 'sfizz';
  const isSurge = engineMode === 'surge';
  const isDexed = engineMode === 'dexed';
  const isFundsp = engineMode === 'fundsp';
  const activeItemsCount = isSfizz
    ? SFIZZ_PATCHES.length
    : isSurge
      ? SURGE_PATCHES.length
      : isDexed
        ? DEXED_PATCHES.length
        : isFundsp
          ? FUNDSP_PATCHES.length
          : filteredInstruments.length;
  const totalPages = getPageCount(activeItemsCount, PAGE_SIZE);
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const visibleInstruments = getPagedInstruments(filteredInstruments, safePage, PAGE_SIZE);
  const visibleSfizzPatches = getPagedInstruments(SFIZZ_PATCHES, safePage, PAGE_SIZE);
  const visibleSurgePatches = getPagedInstruments(SURGE_PATCHES, safePage, PAGE_SIZE);
  const visibleDexedPatches = getPagedInstruments(DEXED_PATCHES, safePage, PAGE_SIZE);
  const visibleFundspPatches = getPagedInstruments(FUNDSP_PATCHES, safePage, PAGE_SIZE);

  const activeInstrument =
    filteredInstruments.find((i) => i.program === selectedProgram) ??
    filterInstrumentsByFamily('all').find((i) => i.program === selectedProgram) ??
    filteredInstruments[0];

  const activeSfizzPatch =
    SFIZZ_PATCHES.find((p) => p.id === sfizzPatchId) ?? SFIZZ_PATCHES[0];

  const activeSurgePatch =
    SURGE_PATCHES.find((p) => p.id === surgePatchId) ?? SURGE_PATCHES[0];

  const activeDexedPatch =
    DEXED_PATCHES.find((p) => p.id === dexedPatchId) ?? DEXED_PATCHES[0];

  const activeFundspPatch =
    FUNDSP_PATCHES.find((p) => p.id === fundspPatchId) ?? FUNDSP_PATCHES[0];

  const activeNsynthBankIndex = Math.max(
    0,
    NSYNTH_BANKS.findIndex((b) => b.id === nsynthBankId)
  );
  const activeNsynthBank = NSYNTH_BANKS[activeNsynthBankIndex] ?? NSYNTH_BANKS[0];

  const blendedNsynth = interpolateNsynthCorners(nsynthX, nsynthY, activeNsynthBank.corners);

  const activeFamily = GM_FAMILIES.find((f) => f.id === familyId) ?? GM_FAMILIES[0];

  const handleCycleFamily = () => {
    const idx = GM_FAMILIES.findIndex((f) => f.id === familyId);
    const next = GM_FAMILIES[(idx + 1) % GM_FAMILIES.length];
    onChangeFamilyId(next.id);
    onChangePage(0);
  };

  const handlePrevPage = () => {
    const nextPage = safePage === 0 ? totalPages - 1 : safePage - 1;
    onChangePage(nextPage);
  };

  const handleNextPage = () => {
    const nextPage = (safePage + 1) % totalPages;
    onChangePage(nextPage);
  };

  const updatePadFromPointer = (clientX: number, clientY: number, triggerPreview: boolean) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clampUnit((clientX - rect.left) / rect.width);
    const y = clampUnit((clientY - rect.top) / rect.height);
    onChangeNsynthXY(x, y, triggerPreview);
  };

  const headerTitle =
    engineMode === 'sfizz'
      ? activeSfizzPatch.name
      : engineMode === 'surge'
        ? activeSurgePatch.name
        : engineMode === 'dexed'
          ? activeDexedPatch.name
          : engineMode === 'fundsp'
            ? activeFundspPatch.name
            : engineMode === 'nsynth'
              ? `NSynth · ${activeNsynthBank.name}`
              : activeInstrument.name;

  const headerCode =
    engineMode === 'sfizz'
      ? 'SFZ'
      : engineMode === 'surge'
        ? 'SURGE'
        : engineMode === 'dexed'
          ? `ALG ${String(activeDexedPatch.algorithm).padStart(2, '0')}`
          : engineMode === 'fundsp'
            ? 'FUNDSP'
            : engineMode === 'nsynth'
              ? 'XY'
              : `#${formatProgramNumber(activeInstrument.program)}`;

  return (
    <div
      data-testid="touchscreen-35"
      className={`bg-[#0E1014] text-slate-100 flex flex-col select-none border border-slate-800 rounded-xl overflow-hidden ${
        isFullscreen
          ? 'w-full max-w-[760px] min-h-[360px] sm:aspect-[3/2] sm:max-h-[calc(100vh-96px)] mx-auto shadow-2xl'
          : 'w-full min-h-[340px] sm:min-h-0 sm:aspect-[3/2]'
      }`}
    >
      {/* Barre supérieure épurée (Header tactile + changement de synthé 1-clic) */}
      <div className="flex items-center justify-between gap-2.5 px-3 py-2 bg-[#161920] border-b border-slate-800 shrink-0">
        <div className="min-w-0 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (view === 'settings' && settingsTab === 'engines') {
                onChangeView(engineMode === 'nsynth' ? 'nsynth' : 'sounds');
              } else {
                openSettingsTab('engines');
              }
            }}
            aria-label="Changer de moteur de synthèse"
            className={`min-h-[38px] px-2.5 py-1 rounded-lg font-mono text-xs font-semibold tabular-nums shrink-0 transition-colors cursor-pointer ${
              view === 'settings' && settingsTab === 'engines'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#222732] hover:bg-[#2C3240] text-amber-400 border border-slate-700/80'
            }`}
          >
            {headerCode} ▾
          </button>
          <span className="font-display text-sm sm:text-base font-semibold text-white truncate">
            {headerTitle}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (view === 'settings') {
              onChangeView(engineMode === 'nsynth' ? 'nsynth' : 'sounds');
            } else {
              openSettingsTab('general');
            }
          }}
          aria-label={view === 'settings' ? 'Retour aux sons' : 'Ouvrir les réglages'}
          className={`min-h-[38px] px-3 py-1.5 rounded-lg flex items-center gap-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
            view === 'settings'
              ? 'bg-amber-500 text-slate-950 font-semibold'
              : 'bg-[#222732] text-slate-100 hover:bg-[#2C3240] border border-slate-700/80'
          }`}
        >
          {view === 'settings' ? (
            <>
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Retour</span>
            </>
          ) : (
            <>
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span className="font-mono tabular-nums">
                {volume}% · {octave >= 0 ? `+${octave}` : octave} · {formatMidiChannel(midiChannel)}
              </span>
            </>
          )}
        </button>
      </div>

      {/* Corps principal : Grille gros boutons | Morph XY NSynth | Réglages */}
      {view === 'nsynth' ? (
        <div className="flex-1 flex flex-col justify-between p-3 gap-2.5 min-h-0">
          <div
            ref={padRef}
            data-testid="touchscreen-nsynth-pad"
            onPointerDown={(e) => {
              draggingRef.current = true;
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              onChangeEngineMode('nsynth');
              updatePadFromPointer(e.clientX, e.clientY, true);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              updatePadFromPointer(e.clientX, e.clientY, false);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            className="relative flex-1 min-h-[180px] rounded-lg bg-[#141820] border border-slate-700/80 cursor-crosshair overflow-hidden touch-none"
          >
            {/* Quadrillage subtil */}
            <div className="absolute inset-x-0 top-1/2 h-px bg-slate-700/40 pointer-events-none" />
            <div className="absolute inset-y-0 left-1/2 w-px bg-slate-700/40 pointer-events-none" />

            {/* 4 coins NSynth */}
            <div className="absolute top-2.5 left-3 text-xs font-semibold text-slate-200 pointer-events-none">
              {activeNsynthBank.corners[0].label}{' '}
              <span className="font-mono text-amber-400">
                {Math.round(blendedNsynth.weights[0] * 100)}%
              </span>
            </div>
            <div className="absolute top-2.5 right-3 text-xs font-semibold text-slate-200 text-right pointer-events-none">
              {activeNsynthBank.corners[1].label}{' '}
              <span className="font-mono text-amber-400">
                {Math.round(blendedNsynth.weights[1] * 100)}%
              </span>
            </div>
            <div className="absolute bottom-2.5 left-3 text-xs font-semibold text-slate-200 pointer-events-none">
              {activeNsynthBank.corners[2].label}{' '}
              <span className="font-mono text-amber-400">
                {Math.round(blendedNsynth.weights[2] * 100)}%
              </span>
            </div>
            <div className="absolute bottom-2.5 right-3 text-xs font-semibold text-slate-200 text-right pointer-events-none">
              {activeNsynthBank.corners[3].label}{' '}
              <span className="font-mono text-amber-400">
                {Math.round(blendedNsynth.weights[3] * 100)}%
              </span>
            </div>

            {/* Curseur tactile XY */}
            <div
              style={{
                left: `${nsynthX * 100}%`,
                top: `${nsynthY * 100}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-amber-500 border-2 border-white shadow-lg pointer-events-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onChangeView('sounds')}
              className="min-h-[48px] px-3 rounded-lg bg-[#1C212B] hover:bg-[#252B38] border border-slate-700/80 text-xs sm:text-sm font-semibold text-slate-100 cursor-pointer"
            >
              Banque Sons
            </button>
            <button
              type="button"
              onClick={() => {
                const next = NSYNTH_BANKS[(activeNsynthBankIndex + 1) % NSYNTH_BANKS.length];
                onChangeNsynthBankId(next.id);
              }}
              aria-label="Changer de banque NSynth"
              className="min-h-[48px] px-2.5 rounded-lg bg-[#1C212B] hover:bg-[#252B38] border border-slate-700/80 flex flex-col items-center justify-center cursor-pointer"
            >
              <span className="text-[10px] text-slate-400 font-mono leading-none">
                Banque {activeNsynthBankIndex + 1}/{NSYNTH_BANKS.length}
              </span>
              <span className="text-xs font-semibold text-amber-400 truncate max-w-full mt-0.5">
                {activeNsynthBank.name}
              </span>
            </button>
            <button
              type="button"
              onClick={onPreviewSound}
              className="min-h-[48px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-4 h-4 shrink-0" />
              <span>Test XY</span>
            </button>
          </div>
        </div>
      ) : view === 'sounds' ? (
        <div className="flex-1 flex flex-col justify-between p-3 gap-2.5 min-h-0">
          {/* Grille 2x3 = 6 gros boutons tactiles (Sfizz SFZ / Surge / Dexed / FunDSP / GM) */}
          {engineMode === 'sfizz' ? (
            <div className="grid grid-cols-2 grid-rows-3 gap-2.5 flex-1 min-h-0">
              {visibleSfizzPatches.map((patch, idx) => {
                const isSelected = patch.id === sfizzPatchId;
                const globalIndex = safePage * PAGE_SIZE + idx + 1;
                return (
                  <button
                    key={patch.id}
                    type="button"
                    onClick={() => onSelectSfizzPatch(patch.id)}
                    className={`min-h-[54px] px-3.5 py-2 rounded-lg text-left flex flex-col justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 border border-amber-400'
                        : 'bg-[#191D25] hover:bg-[#222833] text-slate-100 border border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        SF{String(globalIndex).padStart(2, '0')}
                      </span>
                      <span
                        className={`font-mono text-[11px] uppercase ${
                          isSelected ? 'text-slate-900/80 font-semibold' : 'text-amber-400/90'
                        }`}
                      >
                        {patch.velocityLayers} VEL
                      </span>
                    </div>
                    <span className="font-display text-sm sm:text-base font-semibold leading-tight truncate w-full mt-0.5">
                      {patch.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : engineMode === 'surge' ? (
            <div className="grid grid-cols-2 grid-rows-3 gap-2.5 flex-1 min-h-0">
              {visibleSurgePatches.map((patch, idx) => {
                const isSelected = patch.id === surgePatchId;
                const globalIndex = safePage * PAGE_SIZE + idx + 1;
                return (
                  <button
                    key={patch.id}
                    type="button"
                    onClick={() => onSelectSurgePatch(patch.id)}
                    className={`min-h-[54px] px-3.5 py-2 rounded-lg text-left flex flex-col justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 border border-amber-400'
                        : 'bg-[#191D25] hover:bg-[#222833] text-slate-100 border border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        S{String(globalIndex).padStart(2, '0')}
                      </span>
                      <span
                        className={`font-mono text-[11px] uppercase ${
                          isSelected ? 'text-slate-900/80 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {patch.category}
                      </span>
                    </div>
                    <span className="font-display text-sm sm:text-base font-semibold leading-tight truncate w-full mt-0.5">
                      {patch.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : engineMode === 'dexed' ? (
            <div className="grid grid-cols-2 grid-rows-3 gap-2.5 flex-1 min-h-0">
              {visibleDexedPatches.map((patch, idx) => {
                const isSelected = patch.id === dexedPatchId;
                const globalIndex = safePage * PAGE_SIZE + idx + 1;
                return (
                  <button
                    key={patch.id}
                    type="button"
                    onClick={() => onSelectDexedPatch(patch.id)}
                    className={`min-h-[54px] px-3.5 py-2 rounded-lg text-left flex flex-col justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 border border-amber-400'
                        : 'bg-[#191D25] hover:bg-[#222833] text-slate-100 border border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        D{String(globalIndex).padStart(2, '0')}
                      </span>
                      <span
                        className={`font-mono text-[11px] uppercase ${
                          isSelected ? 'text-slate-900/80 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        ALG {String(patch.algorithm).padStart(2, '0')}
                      </span>
                    </div>
                    <span className="font-display text-sm sm:text-base font-semibold leading-tight truncate w-full mt-0.5">
                      {patch.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : engineMode === 'fundsp' ? (
            <div className="grid grid-cols-2 grid-rows-3 gap-2.5 flex-1 min-h-0">
              {visibleFundspPatches.map((patch, idx) => {
                const isSelected = patch.id === fundspPatchId;
                const globalIndex = safePage * PAGE_SIZE + idx + 1;
                return (
                  <button
                    key={patch.id}
                    type="button"
                    onClick={() => onSelectFundspPatch(patch.id)}
                    className={`min-h-[54px] px-3.5 py-2 rounded-lg text-left flex flex-col justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 border border-amber-400'
                        : 'bg-[#191D25] hover:bg-[#222833] text-slate-100 border border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        F{String(globalIndex).padStart(2, '0')}
                      </span>
                      <span
                        className={`font-mono text-[11px] uppercase truncate ${
                          isSelected ? 'text-slate-900/80 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {patch.category}
                      </span>
                    </div>
                    <span className="font-display text-sm sm:text-base font-semibold leading-tight truncate w-full mt-0.5">
                      {patch.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 grid-rows-3 gap-2.5 flex-1 min-h-0">
              {visibleInstruments.map((inst) => {
                const isSelected = inst.program === selectedProgram;
                return (
                  <button
                    key={inst.program}
                    type="button"
                    onClick={() => onSelectInstrument(inst)}
                    className={`min-h-[54px] px-3.5 py-2 rounded-lg text-left flex flex-col justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 border border-amber-400'
                        : 'bg-[#191D25] hover:bg-[#222833] text-slate-100 border border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {formatProgramNumber(inst.program)}
                      </span>
                      <span
                        className={`font-mono text-[11px] uppercase ${
                          isSelected ? 'text-slate-900/80 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {inst.defaultEngine.toUpperCase()}
                      </span>
                    </div>
                    <span className="font-display text-sm sm:text-base font-semibold leading-tight truncate w-full mt-0.5">
                      {inst.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Accès direct Config / FX / Filtre / Presets & Barre de navigation */}
          <div className="grid grid-cols-4 gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openSettingsTab('general')}
              className="min-h-[38px] px-2 rounded-lg bg-[#171B23] hover:bg-[#222834] border border-slate-700/80 text-xs font-semibold text-amber-400 cursor-pointer"
            >
              Config
            </button>
            <button
              type="button"
              onClick={() => openSettingsTab('effects')}
              className="min-h-[38px] px-2 rounded-lg bg-[#171B23] hover:bg-[#222834] border border-slate-700/80 text-xs font-semibold text-amber-400 cursor-pointer"
            >
              FX
            </button>
            <button
              type="button"
              onClick={() => openSettingsTab('filter')}
              className="min-h-[38px] px-2 rounded-lg bg-[#171B23] hover:bg-[#222834] border border-slate-700/80 text-xs font-semibold text-amber-400 cursor-pointer"
            >
              Filtre
            </button>
            <button
              type="button"
              onClick={() => openSettingsTab('presets')}
              className="min-h-[38px] px-2 rounded-lg bg-[#171B23] hover:bg-[#222834] border border-slate-700/80 text-xs font-semibold text-amber-400 cursor-pointer truncate"
            >
              Presets ({userPresets.length})
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrevPage}
              aria-label="Page précédente"
              className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#1C212B] hover:bg-[#252B38] active:scale-[0.98] text-slate-100 border border-slate-700/80 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer"
            >
              <ChevronUp className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Préc.</span>
            </button>

            {isSfizz || isSurge || isDexed || isFundsp ? (
              <button
                type="button"
                onClick={() => openSettingsTab('engines')}
                className="min-h-[44px] px-2 py-1.5 rounded-lg bg-[#1C212B] hover:bg-[#252B38] text-amber-400 border border-slate-700/80 flex flex-col items-center justify-center cursor-pointer"
              >
                <span className="text-[11px] text-slate-400 leading-none">
                  Page <span className="font-mono tabular-nums">{safePage + 1}/{totalPages}</span>
                </span>
                <span className="text-xs sm:text-sm font-semibold text-amber-400 flex items-center gap-1 mt-0.5">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>Synthés</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCycleFamily}
                aria-label="Changer de famille de sons"
                className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#1C212B] hover:bg-[#252B38] active:scale-[0.98] text-slate-100 border border-slate-700/80 flex flex-col items-center justify-center transition-all cursor-pointer"
              >
                <span className="text-[11px] text-slate-400 leading-none">
                  Page <span className="font-mono tabular-nums">{safePage + 1}/{totalPages}</span>
                </span>
                <span className="text-xs sm:text-sm font-semibold text-amber-400 truncate max-w-full mt-0.5">
                  {activeFamily.shortLabel}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onPreviewSound}
              aria-label="Écouter un accord de test"
              className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#1C212B] hover:bg-[#252B38] active:scale-[0.98] text-slate-100 border border-slate-700/80 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer"
            >
              <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Test</span>
            </button>

            <button
              type="button"
              onClick={handleNextPage}
              aria-label="Page suivante"
              className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#1C212B] hover:bg-[#252B38] active:scale-[0.98] text-slate-100 border border-slate-700/80 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer"
            >
              <span>Suiv.</span>
              <ChevronDown className="w-4 h-4 text-amber-400 shrink-0" />
            </button>
          </div>
        </div>
      ) : (
        /* Vue Réglages épurée tactile : Config | Synthés | Presets | Filtre | FX */
        <div className="flex-1 flex flex-col justify-between p-2.5 gap-2 min-h-0">
          {/* Sélecteur de page Réglages */}
          <div className="grid grid-cols-5 gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsTab('general')}
              className={`min-h-[36px] px-1.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                settingsTab === 'general'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#1C212B] text-slate-300 hover:bg-[#252B38] border border-slate-700/80'
              }`}
            >
              Config
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('engines')}
              className={`min-h-[36px] px-1.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                settingsTab === 'engines'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#1C212B] text-slate-300 hover:bg-[#252B38] border border-slate-700/80'
              }`}
            >
              Synthés
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('presets')}
              className={`min-h-[36px] px-1.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                settingsTab === 'presets'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#1C212B] text-slate-300 hover:bg-[#252B38] border border-slate-700/80'
              }`}
            >
              Presets
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('filter')}
              className={`min-h-[36px] px-1.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                settingsTab === 'filter'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#1C212B] text-slate-300 hover:bg-[#252B38] border border-slate-700/80'
              }`}
            >
              Filtre
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('effects')}
              className={`min-h-[36px] px-1.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                settingsTab === 'effects'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#1C212B] text-slate-300 hover:bg-[#252B38] border border-slate-700/80'
              }`}
            >
              FX
            </button>
          </div>

          {settingsTab === 'engines' ? (
            <div className="grid grid-cols-2 grid-rows-4 gap-2 flex-1 min-h-0">
              {(
                [
                  { id: 'sfizz', label: '★ Sfizz SFZ Studio', sub: '18 banques 16-vel' },
                  { id: 'hybrid', label: 'FluidSynth GM', sub: '128 sons SF2' },
                  { id: 'nsynth', label: 'Magenta NSynth', sub: '12 banques XY' },
                  { id: 'surge', label: 'Surge XT LV2', sub: '36 presets + .fxp' },
                  { id: 'dexed', label: 'Dexed DX7 FM', sub: '30 voix + .syx' },
                  { id: 'fundsp', label: 'FunDSP Rust', sub: '24 graphes Moog' },
                  { id: 'fm', label: 'FM 2-Op', sub: 'Synthèse légère' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChangeEngineMode(opt.id);
                    onChangeView(opt.id === 'nsynth' ? 'nsynth' : 'sounds');
                  }}
                  className={`px-3 py-2 rounded-lg text-left flex flex-col justify-center transition-colors cursor-pointer ${
                    engineMode === opt.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-[#1C212B] text-slate-100 hover:bg-[#252B38] border border-slate-700/80'
                  }`}
                >
                  <span className="text-xs sm:text-sm font-semibold leading-tight truncate">{opt.label}</span>
                  <span
                    className={`font-mono text-[10px] leading-tight mt-0.5 ${
                      engineMode === opt.id ? 'text-slate-900/80' : 'text-slate-400'
                    }`}
                  >
                    {opt.sub}
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSettingsTab('presets')}
                className="px-3 py-2 rounded-lg bg-[#171B23] hover:bg-[#222834] border border-amber-500/40 text-amber-400 text-xs sm:text-sm font-semibold flex flex-col items-start justify-center cursor-pointer"
              >
                <span className="leading-tight">Mes Presets ({userPresets.length})</span>
                <span className="font-mono text-[10px] text-slate-400 leading-tight mt-0.5">Sauver / Rappeler</span>
              </button>
            </div>
          ) : settingsTab === 'presets' ? (
            <div className="flex-1 flex flex-col justify-between gap-2 min-h-0">
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value.slice(0, 22))}
                  placeholder={`Nom (défaut : ${headerTitle.slice(0, 14)})`}
                  aria-label="Nom du preset"
                  className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1 rounded-lg bg-[#101318] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={triggerSavePreset}
                  className="min-h-[38px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>+ Sauver</span>
                </button>
              </div>

              {presetToast && (
                <div className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-medium text-center shrink-0">
                  {presetToast}
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-2 gap-1.5 content-start">
                {userPresets.length === 0 ? (
                  <div className="col-span-2 min-h-[120px] rounded-lg bg-[#171A21] border border-slate-800 flex flex-col items-center justify-center p-4 text-center">
                    <span className="text-xs font-semibold text-slate-200">
                      Aucun preset sauvegardé
                    </span>
                    <span className="text-[11px] text-slate-400 mt-1">
                      Mémorise le moteur, le son, l&apos;octave, le filtre et les effets FX.
                    </span>
                  </div>
                ) : (
                  userPresets.map((preset, idx) => (
                    <div
                      key={preset.id}
                      className="flex items-stretch gap-1 bg-[#171A21] border border-slate-800 rounded-lg overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => onLoadUserPreset(preset)}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-left hover:bg-[#222834] transition-colors cursor-pointer"
                      >
                        <div className="font-mono text-[10px] text-amber-400 leading-none">
                          U{String(idx + 1).padStart(2, '0')} · {preset.engineMode.toUpperCase()}
                        </div>
                        <div className="text-xs font-semibold text-slate-100 truncate mt-0.5">
                          {preset.name}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteUserPreset(preset.id)}
                        aria-label={`Supprimer ${preset.name}`}
                        className="px-2 bg-[#23191D] hover:bg-[#3A2229] text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : settingsTab === 'general' ? (
            <>
              <div className="grid grid-cols-1 gap-1.5 flex-1 min-h-0">
                {/* Volume */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeVolume(Math.max(MIN_VOLUME, volume - 5))}
                    aria-label="Diminuer le volume"
                    className="min-w-[52px] min-h-[36px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Volume Master</div>
                    <div className="font-mono text-sm font-semibold text-white tabular-nums leading-tight">
                      {volume} %
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeVolume(Math.min(MAX_VOLUME, volume + 5))}
                    aria-label="Augmenter le volume"
                    className="min-w-[52px] min-h-[36px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>

                {/* Octave */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeOctave(Math.max(MIN_OCTAVE, octave - 1))}
                    aria-label="Baisser l'octave"
                    className="min-w-[52px] min-h-[36px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Transposition Octave</div>
                    <div className="font-mono text-sm font-semibold text-white tabular-nums leading-tight">
                      {octave > 0 ? `+${octave}` : octave}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeOctave(Math.min(MAX_OCTAVE, octave + 1))}
                    aria-label="Monter l'octave"
                    className="min-w-[52px] min-h-[36px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>

                {/* Canal MIDI */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeMidiChannel(cycleMidiChannel(midiChannel, -1))}
                    aria-label="Canal MIDI précédent"
                    className="min-w-[52px] min-h-[36px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Canal MIDI entrant</div>
                    <div className="font-mono text-sm font-semibold text-amber-400 tabular-nums leading-tight">
                      {formatMidiChannel(midiChannel)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeMidiChannel(cycleMidiChannel(midiChannel, 1))}
                    aria-label="Canal MIDI suivant"
                    className="min-w-[52px] min-h-[36px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Sélecteur Moteur audio tactile + Sauvegarde rapide (2 rangées sur 4 colonnes, 0 cellule orpheline) */}
              <div className="grid grid-cols-4 gap-1.5 shrink-0">
                {(
                  [
                    { id: 'sfizz', label: '★ Sfizz SFZ' },
                    { id: 'hybrid', label: 'FluidSynth' },
                    { id: 'nsynth', label: 'NSynth' },
                    { id: 'surge', label: 'Surge XT' },
                    { id: 'dexed', label: 'Dexed DX7' },
                    { id: 'fundsp', label: 'FunDSP' },
                    { id: 'fm', label: 'FM 2-Op' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChangeEngineMode(opt.id);
                      if (opt.id === 'nsynth') onChangeView('nsynth');
                      else onChangeView('sounds');
                    }}
                    className={`min-h-[34px] px-1.5 py-1 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors whitespace-nowrap cursor-pointer ${
                      engineMode === opt.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-[#1C212B] text-slate-300 hover:bg-[#252B38] border border-slate-700/80'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={triggerSavePreset}
                  className="min-h-[34px] px-1.5 py-1 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 whitespace-nowrap cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{presetToast ? 'Sauvé !' : '+ Sauver'}</span>
                </button>
              </div>
            </>
          ) : settingsTab === 'filter' ? (
            /* Page Filtre (Cutoff / Résonance) & Latence Audio */
            <div className="flex-1 flex flex-col justify-between gap-2 min-h-0">
              <div className="grid grid-cols-1 gap-2 flex-1">
                {/* Filtre Cutoff */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeFilterCutoff(stepFilterCutoffHz(filterCutoff, -1))}
                    aria-label="Diminuer la fréquence Cutoff"
                    className="min-w-[52px] min-h-[42px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer shrink-0"
                  >
                    −
                  </button>
                  <div className="flex-1 min-w-0 text-center space-y-1">
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-[11px] text-slate-400">Filtre Cutoff</span>
                      <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        {filterCutoff} Hz
                      </span>
                    </div>
                    <input
                      type="range"
                      min={MIN_FILTER_CUTOFF_HZ}
                      max={MAX_FILTER_CUTOFF_HZ}
                      step={20}
                      value={filterCutoff}
                      onChange={(e) => onChangeFilterCutoff(clampFilterCutoffHz(Number(e.target.value)))}
                      aria-label="Fréquence de coupure Cutoff"
                      className="w-full h-1.5 accent-amber-500 cursor-pointer block"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeFilterCutoff(stepFilterCutoffHz(filterCutoff, 1))}
                    aria-label="Augmenter la fréquence Cutoff"
                    className="min-w-[52px] min-h-[42px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer shrink-0"
                  >
                    +
                  </button>
                </div>

                {/* Résonance Q */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeFilterResonance(clampFilterResonance(filterResonance - 1))}
                    aria-label="Diminuer la résonance"
                    className="min-w-[52px] min-h-[42px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer shrink-0"
                  >
                    −
                  </button>
                  <div className="flex-1 min-w-0 text-center space-y-1">
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-[11px] text-slate-400">Résonance (Q)</span>
                      <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        Q {filterResonance.toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={MIN_FILTER_RESONANCE}
                      max={MAX_FILTER_RESONANCE}
                      step={0.5}
                      value={filterResonance}
                      onChange={(e) => onChangeFilterResonance(clampFilterResonance(Number(e.target.value)))}
                      aria-label="Résonance du filtre"
                      className="w-full h-1.5 accent-amber-500 cursor-pointer block"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeFilterResonance(clampFilterResonance(filterResonance + 1))}
                    aria-label="Augmenter la résonance"
                    className="min-w-[52px] min-h-[42px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer shrink-0"
                  >
                    +
                  </button>
                </div>

                {/* Latence Audio (Tampon ALSA / WebAudio) */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeBufferFrames(cycleBufferFrames(bufferFrames, -1))}
                    aria-label="Réduire la latence audio"
                    className="min-w-[52px] min-h-[42px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer shrink-0"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Latence Audio (Buffer)</div>
                    <div className="font-mono text-sm font-semibold text-white tabular-nums leading-tight">
                      {bufferFrames} fr ·{' '}
                      <span className="text-amber-400">
                        {computeAudioLatencyMs(bufferFrames, sampleRate)} ms
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeBufferFrames(cycleBufferFrames(bufferFrames, 1))}
                    aria-label="Augmenter la latence audio"
                    className="min-w-[52px] min-h-[42px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer shrink-0"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onPreviewSound}
                className="min-h-[38px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>Tester le Filtre &amp; Latence</span>
              </button>
            </div>
          ) : (
            /* Page d'effets : Reverb & Delay */
            <div className="flex-1 flex flex-col justify-between gap-1.5 min-h-0">
              <div className="grid grid-cols-1 gap-1.5 flex-1">
                {/* Reverb Mix */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeReverbMix(Math.max(MIN_EFFECT_MIX, reverbMix - 5))}
                    aria-label="Diminuer la reverb"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Reverb Stéréo (Mix)</div>
                    <div className="font-mono text-sm font-semibold text-amber-400 tabular-nums leading-tight">
                      {reverbMix} %
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeReverbMix(Math.min(MAX_EFFECT_MIX, reverbMix + 5))}
                    aria-label="Augmenter la reverb"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>

                {/* Delay Mix */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeDelayMix(Math.max(MIN_EFFECT_MIX, delayMix - 5))}
                    aria-label="Diminuer le delay"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Delay Écho (Mix)</div>
                    <div className="font-mono text-sm font-semibold text-amber-400 tabular-nums leading-tight">
                      {delayMix} %
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeDelayMix(Math.min(MAX_EFFECT_MIX, delayMix + 5))}
                    aria-label="Augmenter le delay"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>

                {/* Temps Delay ms */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeDelayMs(Math.max(MIN_DELAY_MS, delayMs - 20))}
                    aria-label="Raccourcir le temps de delay"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Temps Delay</div>
                    <div className="font-mono text-sm font-semibold text-white tabular-nums leading-tight">
                      {delayMs} ms
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeDelayMs(Math.min(MAX_DELAY_MS, delayMs + 20))}
                    aria-label="Allonger le temps de delay"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>

                {/* Feedback Delay */}
                <div className="flex items-center justify-between gap-3 bg-[#171A21] border border-slate-800 rounded-lg px-3 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeDelayFeedback(Math.max(MIN_DELAY_FEEDBACK, delayFeedback - 5))}
                    aria-label="Diminuer le feedback du delay"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <div className="text-[11px] text-slate-400 leading-tight">Répétitions (Feedback)</div>
                    <div className="font-mono text-sm font-semibold text-white tabular-nums leading-tight">
                      {delayFeedback} %
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeDelayFeedback(Math.min(MAX_DELAY_FEEDBACK, delayFeedback + 5))}
                    aria-label="Augmenter le feedback du delay"
                    className="min-w-[52px] min-h-[38px] rounded-lg bg-[#232834] hover:bg-[#2E3545] text-white text-lg font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onPreviewSound}
                className="min-h-[38px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>Écouter avec Effets (Delay + Reverb)</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
