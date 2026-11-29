import React, { useEffect, useRef, useState } from 'react';
import { Usb } from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { GmInstrument, SynthEngineMode } from '../lib/gmBank';
import { MidiChannelSetting, matchesMidiChannel, midiNoteToName } from '../lib/synthMath';

interface MiniKeyboardProps {
  instrument: GmInstrument;
  engineMode: SynthEngineMode;
  octave: number;
  volume: number;
  midiChannel: MidiChannelSetting;
  nsynthX: number;
  nsynthY: number;
  nsynthBankId: string;
  surgePatchId: string;
  dexedPatchId: string;
  fundspPatchId: string;
  sfizzPatchId: string;
  onProgramChangeFromMidi?: (program1Based: number) => void;
}

interface PianoKeyDef {
  midi: number;
  isBlack: boolean;
  pcKey: string;
}

const PIANO_KEYS: PianoKeyDef[] = [
  { midi: 60, isBlack: false, pcKey: 'Q' },
  { midi: 61, isBlack: true, pcKey: 'Z' },
  { midi: 62, isBlack: false, pcKey: 'S' },
  { midi: 63, isBlack: true, pcKey: 'E' },
  { midi: 64, isBlack: false, pcKey: 'D' },
  { midi: 65, isBlack: false, pcKey: 'F' },
  { midi: 66, isBlack: true, pcKey: 'T' },
  { midi: 67, isBlack: false, pcKey: 'G' },
  { midi: 68, isBlack: true, pcKey: 'Y' },
  { midi: 69, isBlack: false, pcKey: 'H' },
  { midi: 70, isBlack: true, pcKey: 'U' },
  { midi: 71, isBlack: false, pcKey: 'J' },
  { midi: 72, isBlack: false, pcKey: 'K' },
  { midi: 73, isBlack: true, pcKey: 'O' },
  { midi: 74, isBlack: false, pcKey: 'L' },
  { midi: 75, isBlack: true, pcKey: 'P' },
  { midi: 76, isBlack: false, pcKey: 'M' },
];

export const MiniKeyboard: React.FC<MiniKeyboardProps> = ({
  instrument,
  engineMode,
  octave,
  volume,
  midiChannel,
  nsynthX,
  nsynthY,
  nsynthBankId,
  surgePatchId,
  dexedPatchId,
  fundspPatchId,
  sfizzPatchId,
  onProgramChangeFromMidi,
}) => {
  const [activeNotes, setActiveNotes] = useState<number[]>([]);
  const [midiDeviceName, setMidiDeviceName] = useState<string | null>(null);
  const [midiUnsupported, setMidiUnsupported] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    instrument,
    engineMode,
    octave,
    volume,
    midiChannel,
    nsynthX,
    nsynthY,
    nsynthBankId,
    surgePatchId,
    dexedPatchId,
    fundspPatchId,
    sfizzPatchId,
  });
  stateRef.current = {
    instrument,
    engineMode,
    octave,
    volume,
    midiChannel,
    nsynthX,
    nsynthY,
    nsynthBankId,
    surgePatchId,
    dexedPatchId,
    fundspPatchId,
    sfizzPatchId,
  };

  const triggerNoteOn = (midi: number, velocity = 104) => {
    const s = stateRef.current;
    audioEngine.noteOn(midi, {
      instrument: s.instrument,
      engineMode: s.engineMode,
      octaveShift: s.octave,
      volumePercent: s.volume,
      velocity,
      nsynthX: s.nsynthX,
      nsynthY: s.nsynthY,
      nsynthBankId: s.nsynthBankId,
      surgePatchId: s.surgePatchId,
      dexedPatchId: s.dexedPatchId,
      fundspPatchId: s.fundspPatchId,
      sfizzPatchId: s.sfizzPatchId,
    });
    setActiveNotes((prev) => (prev.includes(midi) ? prev : [...prev, midi]));
  };

  const triggerNoteOff = (midi: number) => {
    audioEngine.noteOff(midi);
    setActiveNotes((prev) => prev.filter((n) => n !== midi));
  };

  useEffect(() => {
    let rafId = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const analyser = audioEngine.getAnalyser();
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = '#0D0F13';
          ctx.fillRect(0, 0, w, h);

          ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.stroke();

          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 2;
          ctx.beginPath();

          if (analyser) {
            const data = new Uint8Array(analyser.fftSize);
            analyser.getByteTimeDomainData(data);
            const slice = w / data.length;
            for (let i = 0; i < data.length; i++) {
              const v = data[i] / 128.0;
              const y = (v * h) / 2;
              if (i === 0) ctx.moveTo(0, y);
              else ctx.lineTo(i * slice, y);
            }
          } else {
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
          }
          ctx.stroke();
        }
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      const key = e.key.toUpperCase();
      const found = PIANO_KEYS.find((k) => k.pcKey === key);
      if (found) {
        triggerNoteOn(found.midi, 102);
      }
    };
    const up = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      const found = PIANO_KEYS.find((k) => k.pcKey === key);
      if (found) {
        triggerNoteOff(found.midi);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const connectWebMidi = async () => {
    const nav = navigator as Navigator & {
      requestMIDIAccess?: () => Promise<MIDIAccess>;
    };
    if (!nav.requestMIDIAccess) {
      setMidiUnsupported(true);
      return;
    }
    try {
      const access = await nav.requestMIDIAccess();
      const inputs = Array.from(access.inputs.values());
      if (inputs.length === 0) {
        setMidiDeviceName('Aucun clavier MIDI détecté');
        return;
      }
      inputs.forEach((input) => {
        setMidiDeviceName(input.name ?? 'Contrôleur MIDI USB');
        input.onmidimessage = (msg: MIDIMessageEvent) => {
          const data = msg.data;
          if (!data || data.length < 2) return;
          const status = data[0] & 0xf0;
          const ch1Based = (data[0] & 0x0f) + 1;
          if (!matchesMidiChannel(ch1Based, stateRef.current.midiChannel)) return;

          if (status === 0x90 && data[2] > 0) {
            triggerNoteOn(data[1], data[2]);
          } else if (status === 0x80 || (status === 0x90 && data[2] === 0)) {
            triggerNoteOff(data[1]);
          } else if (status === 0xc0 && onProgramChangeFromMidi) {
            onProgramChangeFromMidi(data[1] + 1);
          }
        };
      });
    } catch {
      setMidiUnsupported(true);
    }
  };

  const whiteKeys = PIANO_KEYS.filter((k) => !k.isBlack);

  return (
    <div className="bg-[#161920] border border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-200">
            Clavier d’audition & Oscilloscope
          </span>
          <span className="text-xs text-slate-400 font-mono">
            {activeNotes.length > 0
              ? activeNotes.map((n) => midiNoteToName(n + octave * 12)).join(' ')
              : 'Touches AZERTY (Q-M) ou clic'}
          </span>
        </div>

        <button
          type="button"
          onClick={connectWebMidi}
          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#222732] hover:bg-[#2B313F] border border-slate-700/80 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Usb className="w-3.5 h-3.5 text-amber-400" />
          <span>
            {midiUnsupported
              ? 'WebMIDI non supporté'
              : midiDeviceName ?? 'Connecter clavier MIDI USB'}
          </span>
        </button>
      </div>

      <canvas
        ref={canvasRef}
        data-testid="synth-oscilloscope"
        width={640}
        height={56}
        className="w-full h-14 rounded-lg border border-slate-800 block"
      />

      <div className="relative h-28 select-none">
        <div className="grid grid-cols-10 gap-1 h-full">
          {whiteKeys.map((k) => {
            const active = activeNotes.includes(k.midi);
            return (
              <button
                key={k.midi}
                type="button"
                aria-label={`Note ${midiNoteToName(k.midi + octave * 12)}`}
                onPointerDown={() => triggerNoteOn(k.midi)}
                onPointerUp={() => triggerNoteOff(k.midi)}
                onPointerLeave={() => triggerNoteOff(k.midi)}
                className={`h-full rounded-b-lg border flex flex-col justify-end items-center pb-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-slate-100 hover:bg-white border-slate-300 text-slate-600'
                }`}
              >
                <span className="font-mono text-[11px] font-semibold">{k.pcKey}</span>
              </button>
            );
          })}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-0 h-16">
          {[
            { midi: 61, pcKey: 'Z', left: '7%' },
            { midi: 63, pcKey: 'E', left: '17%' },
            { midi: 66, pcKey: 'T', left: '37%' },
            { midi: 68, pcKey: 'Y', left: '47%' },
            { midi: 70, pcKey: 'U', left: '57%' },
            { midi: 73, pcKey: 'O', left: '77%' },
            { midi: 75, pcKey: 'P', left: '87%' },
          ].map((bk) => {
            const active = activeNotes.includes(bk.midi);
            return (
              <button
                key={bk.midi}
                type="button"
                aria-label={`Note ${midiNoteToName(bk.midi + octave * 12)}`}
                style={{ left: bk.left }}
                onPointerDown={() => triggerNoteOn(bk.midi)}
                onPointerUp={() => triggerNoteOff(bk.midi)}
                onPointerLeave={() => triggerNoteOff(bk.midi)}
                className={`pointer-events-auto absolute w-[6%] min-w-[24px] h-full rounded-b-md border shadow-md flex flex-col justify-end items-center pb-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500 border-amber-300 text-slate-950'
                    : 'bg-[#12151B] hover:bg-[#1E232D] border-slate-700 text-slate-300'
                }`}
              >
                <span className="font-mono text-[10px]">{bk.pcKey}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
