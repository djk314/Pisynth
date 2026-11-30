import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FolderOpen, Terminal } from 'lucide-react';
import {
  BufferSizeOption,
  OsBuildConfig,
  ScreenDriverId,
  generateAllOsFiles,
} from '../lib/debianOsGenerator';

interface DebianOsBuilderProps {
  config: OsBuildConfig;
  onChangeConfig: (next: OsBuildConfig) => void;
}

export const DebianOsBuilder: React.FC<DebianOsBuilderProps> = ({
  config,
  onChangeConfig,
}) => {
  const files = useMemo(() => generateAllOsFiles(config), [config]);
  const [activeFileId, setActiveFileId] = useState<string>(files[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0];

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard API fallback ignored if denied
    }
  };

  const masterScript = files.find((f) => f.id === 'build-script') ?? files[0];
  const presetsScript = files.find((f) => f.id === 'download-presets') ?? files[0];

  return (
    <div className="space-y-6">
      {/* Configuration matérielle cible */}
      <section className="bg-[#161920] border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Paramètres du Mini-OS Debian (Clé USB)
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Raspberry Pi 4 (4 Go) · Carte son Audio Injector WM8731 · Démarrage automatique Kiosk
            </p>
          </div>
          <button
            type="button"
            onClick={() => downloadFile(masterScript.filename, masterScript.content)}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Télécharger build-pisynth-usb.sh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="screen-driver-select"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              Écran tactile Pi 4
            </label>
            <select
              id="screen-driver-select"
              value={config.screenDriver}
              onChange={(e) =>
                onChangeConfig({ ...config, screenDriver: e.target.value as ScreenDriverId })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="waveshare5dsi">Waveshare 5&quot; DSI Touch (800×480 · /dev/fb0 KMS)</option>
              <option value="waveshare35a">Waveshare 3.5&quot; SPI (waveshare35a · /dev/fb1)</option>
              <option value="piscreen">PiScreen 3.5&quot; SPI DRM/KMS (/dev/fb0)</option>
              <option value="hdmi35">Écran 3.5&quot; HDMI natif (480×320 · KMS)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="screen-rotation-select"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              Orientation affichage
            </label>
            <select
              id="screen-rotation-select"
              value={config.screenRotation}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  screenRotation: Number(e.target.value) as 0 | 90 | 180 | 270,
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value={90}>90° (Paysage standard)</option>
              <option value={270}>270° (Paysage inversé)</option>
              <option value={0}>0° (Natif)</option>
              <option value={180}>180° (Inversé)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="alsa-buffer-select"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              Tampon ALSA Audio Injector (WM8731)
            </label>
            <select
              id="alsa-buffer-select"
              value={config.bufferFrames}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  bufferFrames: Number(e.target.value) as BufferSizeOption,
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value={64}>64 frames (Ultra-faible latence · 2.7 ms)</option>
              <option value={128}>128 frames (Recommandé · 5.3 ms)</option>
              <option value={256}>256 frames (Sécurisé · 10.7 ms)</option>
              <option value={512}>512 frames (Stabilité max · 21.3 ms)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="sample-rate-select"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              Fréquence d’échantillonnage
            </label>
            <select
              id="sample-rate-select"
              value={config.sampleRate}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  sampleRate: Number(e.target.value) as 44100 | 48000,
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value={48000}>48 000 Hz (Natif WM8731)</option>
              <option value={44100}>44 100 Hz</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="os-hostname-input"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              Nom d’hôte Debian
            </label>
            <input
              id="os-hostname-input"
              type="text"
              value={config.hostname}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  hostname: e.target.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24) || 'pisynth-gm',
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 font-mono text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-end">
            <label className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-200">OverlayFS anti-coupure USB</span>
              <input
                type="checkbox"
                checked={config.readOnlyOverlay}
                onChange={(e) =>
                  onChangeConfig({ ...config, readOnlyOverlay: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>

          <div>
            <label
              htmlFor="soundfont-select"
              className="block text-xs font-medium text-slate-400 mb-1.5"
            >
              FluidSynth SoundFont GM (4 cœurs · 128 voix)
            </label>
            <select
              id="soundfont-select"
              value={config.soundfontChoice}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  soundfontChoice: e.target.value as OsBuildConfig['soundfontChoice'],
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="timbres-of-heaven">Timbres of Heaven (~380 Mo · Ultra-Réaliste GM)</option>
              <option value="arachno">Arachno SoundFont (~136 Mo · Expressif &amp; Studio)</option>
              <option value="musescore-general">MuseScore General HQ (~400 Mo · Orchestral)</option>
              <option value="generaluser-gs">GeneralUser GS (~30 Mo · Dynamique &amp; léger)</option>
              <option value="fluid-r3">FluidR3_GM (~140 Mo · Classique Debian)</option>
            </select>
          </div>

          <div className="flex items-end">
            <label className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-200">Inclure Sfizz SFZ Studio (Salamander / VPO)</span>
              <input
                type="checkbox"
                checked={config.includeSfizz}
                onChange={(e) =>
                  onChangeConfig({ ...config, includeSfizz: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>

          <div className="flex items-end">
            <label className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-200">Inclure Magenta NSynth (XY)</span>
              <input
                type="checkbox"
                checked={config.includeNsynth}
                onChange={(e) =>
                  onChangeConfig({ ...config, includeNsynth: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>

          <div className="flex items-end">
            <label className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-200">Inclure Surge XT ARM64 (LV2)</span>
              <input
                type="checkbox"
                checked={config.includeSurgeXt}
                onChange={(e) =>
                  onChangeConfig({ ...config, includeSurgeXt: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>

          <div className="flex items-end">
            <label className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-200">Inclure Dexed DX7 (LV2 + .syx)</span>
              <input
                type="checkbox"
                checked={config.includeDexed}
                onChange={(e) =>
                  onChangeConfig({ ...config, includeDexed: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>

          <div className="flex items-end">
            <label className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#101318] border border-slate-700 flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-200">Inclure FunDSP (Rust DSP)</span>
              <input
                type="checkbox"
                checked={config.includeFundsp}
                onChange={(e) =>
                  onChangeConfig({ ...config, includeFundsp: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Inspecteur des fichiers système générés */}
      <section className="bg-[#161920] border border-slate-800 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-[#13161C]">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Fichiers système Debian">
            {files.map((file) => {
              const active = file.id === activeFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveFileId(file.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg font-mono text-xs transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-[#1E232D]'
                  }`}
                >
                  {file.filename}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleCopy(activeFile.id, activeFile.content)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#222732] hover:bg-[#2B313F] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copié</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copier</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => downloadFile(activeFile.filename, activeFile.content)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#222732] hover:bg-[#2B313F] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Télécharger</span>
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="font-mono text-amber-400">{activeFile.targetPath}</span>
          <span>{activeFile.summary}</span>
        </div>

        <pre className="p-4 overflow-x-auto max-h-[420px] text-xs leading-relaxed font-mono text-slate-200 bg-[#0D0F13]">
          <code>{activeFile.content}</code>
        </pre>
      </section>

      {/* Procédure de création sur clé USB */}
      <section className="bg-[#161920] border border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2.5 mb-4">
          <Terminal className="w-4 h-4 text-amber-400 shrink-0" />
          <h3 className="font-display text-base font-semibold text-white">
            Procédure de déploiement sur clé USB (Raspberry Pi 4 4 Go)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div className="space-y-1.5">
            <div className="font-mono text-xs text-amber-400">01 · Boot USB Pi 4</div>
            <p className="text-slate-300 leading-relaxed">
              Vérifiez que l’EEPROM du Pi 4 autorise le démarrage USB (<code className="font-mono text-xs text-slate-100">BOOT_ORDER=0xf41</code> via Raspberry Pi Imager).
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-xs text-amber-400">02 · Base Debian Lite</div>
            <p className="text-slate-300 leading-relaxed">
              Flashez Debian / Raspberry Pi OS Bookworm Lite (64-bit) sur une clé USB 3.0 rapide (16 Go minimum).
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-xs text-amber-400">03 · Provisionnement</div>
            <p className="text-slate-300 leading-relaxed">
              Montez la clé USB sous Linux et lancez <code className="font-mono text-xs text-slate-100">sudo bash build-pisynth-usb.sh /mnt/usb-root</code>.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-xs text-amber-400">04 · Audio Injector</div>
            <p className="text-slate-300 leading-relaxed">
              Enfichez la carte Audio Injector Stereo + l’écran tactile (DSI 5&quot; ou SPI 3.5&quot;), branchez votre clavier MIDI USB et allumez le Pi 4.
            </p>
          </div>
        </div>
      </section>

      {/* Où trouver plus de presets et dossiers USB sur le Pi 4 */}
      <section className="bg-[#161920] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-white">
              Banques &amp; Presets Externes (Où trouver plus de sons)
            </h3>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-mono text-xs text-slate-400">
              Chargés automatiquement au démarrage du Pi 4
            </span>
            <button
              type="button"
              onClick={() => downloadFile(presetsScript.filename, presetsScript.content)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Télécharger download-presets.sh (wget)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="bg-[#101318] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="font-mono text-amber-400 font-semibold">Surge XT (.fxp)</div>
            <div className="font-mono text-[11px] text-slate-300 break-all">
              /opt/pisynth/surge-presets/
            </div>
            <p className="text-slate-400 leading-relaxed">
              +2 000 patchs officiels dans <code className="text-slate-200">/opt/surge/resources/data/patches_factory</code> &amp; <code className="text-slate-200">patches_3rdparty</code>, et sur <span className="text-slate-200">patchstorage.com/platform/surge-xt/</span> (section <em>Patches</em>) ou <span className="text-slate-200">surge-synth-team.github.io</span>.
            </p>
          </div>

          <div className="bg-[#101318] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="font-mono text-amber-400 font-semibold">Dexed DX7 (.syx)</div>
            <div className="font-mono text-[11px] text-slate-300 break-all">
              /opt/pisynth/dexed-sysex/
            </div>
            <p className="text-slate-400 leading-relaxed">
              Archive communautaire <span className="text-slate-200">Dexed_cart_1.0.zip</span> (des milliers de cartouches 32 voix DX7/TX7 via <span className="text-slate-200">github.com/asb2m10/dexed</span> et <span className="text-slate-200">homepages.abdn.ac.uk/d.j.benson/dx7/</span>). Chaque fichier <code className="text-slate-200">.syx</code> est décodé automatiquement.
            </p>
          </div>

          <div className="bg-[#101318] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="font-mono text-amber-400 font-semibold">Sfizz Studio (.sfz)</div>
            <div className="font-mono text-[11px] text-slate-300 break-all">
              /opt/pisynth/sfz-banks/
            </div>
            <p className="text-slate-400 leading-relaxed">
              Répertoire officiel gratuit <span className="text-slate-200">sfzinstruments.github.io</span> : <em>Salamander Grand Piano V3</em>, <em>Virtual Playing Orchestra 3.0</em>, <em>Piano in 162</em>, guitares &amp; basses <em>Karoryfer</em>.
            </p>
          </div>

          <div className="bg-[#101318] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="font-mono text-amber-400 font-semibold">FluidSynth GM (.sf2 / .sf3)</div>
            <div className="font-mono text-[11px] text-slate-300 break-all">
              /usr/share/sounds/sf2/
            </div>
            <p className="text-slate-400 leading-relaxed">
              <em>Timbres of Heaven</em>, <em>Arachno SoundFont</em>, <em>MuseScore General</em>, <em>GeneralUser GS</em> et milliers de banques gratuites sur <span className="text-slate-200">musical-artifacts.com</span>.
            </p>
          </div>

          <div className="bg-[#101318] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="font-mono text-amber-400 font-semibold">NSynth XY &amp; FunDSP</div>
            <div className="font-mono text-[11px] text-slate-300 break-all">
              /opt/pisynth/nsynth-grids/
            </div>
            <p className="text-slate-400 leading-relaxed">
              Grilles audio <span className="text-slate-200">googlecreativelab/open-nsynth-super</span> (12 banques intégrées) et graphes Rust <span className="text-slate-200">SamiPerttu/fundsp</span> (éditables en direct avec Filtre + FX et sauvables en presets).
            </p>
          </div>

          <div className="bg-[#101318] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="font-mono text-amber-400 font-semibold">Mes Presets Utilisateur</div>
            <div className="font-mono text-[11px] text-slate-300 break-all">
              /opt/pisynth/user_presets.json
            </div>
            <p className="text-slate-400 leading-relaxed">
              Sauvés depuis <strong className="text-slate-200">CONFIG → + SAUVER</strong> ou <strong className="text-slate-200">PRESETS</strong>. Note : désactivez <code className="text-slate-200">OverlayFS</code> dans <code className="text-slate-200">raspi-config</code> si vous voulez conserver vos sauvegardes après coupure électrique.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
