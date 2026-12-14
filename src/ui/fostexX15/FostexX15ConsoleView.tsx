import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CassetteState } from '../../cassette/Cassette';
import {
  EMPTY_TRACK_SIGNAL_ACTIVITY,
  type TrackSignalActivityTuple,
} from '../../cassette/TapeActivity';
import type { ReelGeometry } from '../../cassette/TapePosition';
import type { StageMeterTelemetry } from '../../dsp/metering/ChannelMeter';
import { TAPE_PROFILES } from '../../dsp/tape/TapeProfiles';
import type { KernelTelemetrySnapshot } from '../../dsp/tape/TapeCoreKernel';
import {
  buildChannelInputSelectorModel,
  parseChannelInputSelectorValue,
} from '../../audio/AudioInputCatalog';
import {
  type AudioInputDeviceInfo,
  type EngineLiveTelemetry,
} from '../../engine/AudioEngine';
import {
  listEqualizerHardwareModules,
  listPreampHardwareModules,
  resolveEqualizerModuleConfig,
} from '../../machines/HardwareModuleCatalog';
import type { MachineId } from '../../machines/Machine';
import { detectFostexX15PingPongFeedback } from '../../machines/fostexX15/FostexX15Routing';
import type {
  FostexX15ChannelState,
  FostexX15SystemSessionExtension,
  FostexX15TelemetryData,
  X15InputSelect,
  X15RecAssign,
} from '../../machines/fostexX15/FostexX15Types';
import type { ChannelMixerState, LoopRangeState, TransportSnapshot } from '../../session/Session';
import type { TrackState } from '../../session/Track';
import { LinearFader } from '../controls/LinearFader';
import { RotaryKnob } from '../controls/RotaryKnob';
import { TapeTimelinePanel } from '../transport/TapeTimelinePanel';

const X15_LED_SEGMENTS = [
  { id: '+6', label: '+6', threshold: 0.92, color: '#ef3324', dim: 'rgba(239, 51, 36, 0.22)' },
  { id: '+3', label: '+3', threshold: 0.78, color: '#ef3324', dim: 'rgba(239, 51, 36, 0.20)' },
  { id: '0', label: '0', threshold: 0.62, color: '#e84c22', dim: 'rgba(232, 76, 34, 0.22)' },
  { id: '-3', label: '-3', threshold: 0.48, color: '#f1962b', dim: 'rgba(241, 150, 43, 0.20)' },
  { id: '-6', label: '-6', threshold: 0.34, color: '#f1962b', dim: 'rgba(241, 150, 43, 0.18)' },
  { id: '-10', label: '-10', threshold: 0.21, color: '#8ad43e', dim: 'rgba(138, 212, 62, 0.18)' },
  { id: '-14', label: '-14', threshold: 0.10, color: '#6ec44b', dim: 'rgba(110, 196, 75, 0.16)' },
  { id: '-20', label: '-20', threshold: 0.025, color: '#6ec44b', dim: 'rgba(110, 196, 75, 0.15)' },
] as const;

const HUB_TEETH = [0, 60, 120, 180, 240, 300] as const;

export interface FostexX15ConsoleViewProps {
  extension: FostexX15SystemSessionExtension;
  cassette: CassetteState;
  transport: TransportSnapshot;
  reelGeometry: ReelGeometry;
  telemetry: KernelTelemetrySnapshot;
  channels: readonly ChannelMixerState[];
  tracks: readonly TrackState[];
  signalActivity?: TrackSignalActivityTuple;
  loop?: LoopRangeState;
  loopError?: string | null;
  audioInputDevices: readonly AudioInputDeviceInfo[];
  availablePhysicalInputs: number;
  hasTestSynthChannel: boolean;
  micConnected: boolean;
  connectedDeviceSummary: string | null;
  inputSignalLevels: readonly number[];
  recordingError: string | null;
  channelFxCounts?: readonly number[];
  hasCustomPreOrEq?: boolean;
  subscribeLiveTelemetry?: (cb: (live: EngineLiveTelemetry) => void) => () => void;
  onUpdateExtension: (
    updater: (prev: FostexX15SystemSessionExtension) => FostexX15SystemSessionExtension
  ) => void;
  onChannelAudioInputChange: (
    channelIndex: number,
    deviceId: string,
    inputChannel: number
  ) => void;
  onDetectAudioDevices: () => void;
  onTriggerSynthNote: (freq: number) => void;
  onImportTrackFile: (trackIndex: 0 | 1 | 2 | 3, file: File) => void;
  onFocusChannelFx?: (channelIndex: number) => void;
  onRestoreFactoryPreEq?: () => void;
  onPlay: () => void;
  onStop: () => void;
  onPause: () => void;
  onRecord: () => void;
  onRecordReady: () => void;
  onRewind: () => void;
  onFastForward: () => void;
  onResetCounter: () => void;
  onSetPitch: (pitchFraction: number) => void;
  onSetPhonesLevel: (level: number) => void;
  onSeekMeters: (meters: number) => void;
  onSetLoopIn?: (meters: number | null) => void;
  onSetLoopOut?: (meters: number | null) => void;
  onClearLoop?: () => void;
  onToggleLoop?: () => void;
  onOpenCassetteDialog: () => void;
  onAutomationTouch?: (target: string, touched: boolean) => void;
}

export const FostexX15ConsoleView: React.FC<FostexX15ConsoleViewProps> = ({
  extension,
  cassette,
  transport,
  reelGeometry,
  telemetry,
  channels,
  tracks,
  signalActivity = EMPTY_TRACK_SIGNAL_ACTIVITY,
  loop = { enabled: false, inMeters: null, outMeters: null },
  loopError = null,
  audioInputDevices,
  availablePhysicalInputs,
  micConnected,
  connectedDeviceSummary,
  inputSignalLevels,
  recordingError,
  channelFxCounts = [0, 0],
  hasCustomPreOrEq = false,
  subscribeLiveTelemetry,
  onUpdateExtension,
  onChannelAudioInputChange,
  onDetectAudioDevices,
  onTriggerSynthNote,
  onImportTrackFile,
  onFocusChannelFx,
  onRestoreFactoryPreEq,
  onPlay,
  onStop,
  onPause,
  onRecord,
  onRecordReady,
  onRewind,
  onFastForward,
  onResetCounter,
  onSetPitch,
  onSetPhonesLevel,
  onSeekMeters,
  onSetLoopIn,
  onSetLoopOut,
  onClearLoop,
  onToggleLoop,
  onOpenCassetteDialog,
  onAutomationTouch,
}) => {
  const leftSpoolRef = useRef<SVGGElement>(null);
  const rightSpoolRef = useRef<SVGGElement>(null);
  const angleLRef = useRef(0);
  const angleRRef = useRef(0);
  const activeTouchTargetRef = useRef<string | null>(null);
  const onAutomationTouchRef = useRef(onAutomationTouch);
  onAutomationTouchRef.current = onAutomationTouch;

  const beginTouch = (target: string) => {
    if (activeTouchTargetRef.current && activeTouchTargetRef.current !== target) {
      onAutomationTouchRef.current?.(activeTouchTargetRef.current, false);
    }
    activeTouchTargetRef.current = target;
    onAutomationTouchRef.current?.(target, true);
  };

  const endTouch = () => {
    if (activeTouchTargetRef.current) {
      const target = activeTouchTargetRef.current;
      activeTouchTargetRef.current = null;
      onAutomationTouchRef.current?.(target, false);
    }
  };

  useEffect(() => {
    return () => endTouch();
  }, []);

  const [liveTransport, setLiveTransport] = useState<TransportSnapshot>(transport);
  const [liveReel, setLiveReel] = useState<ReelGeometry>(reelGeometry);
  const [liveX15, setLiveX15] = useState<FostexX15TelemetryData | undefined>(
    telemetry.fostexX15Telemetry
  );
  const [liveLineOut, setLiveLineOut] = useState<readonly StageMeterTelemetry[]>(
    telemetry.masterMeters
  );

  useEffect(() => {
    setLiveTransport(transport);
  }, [transport]);

  useEffect(() => {
    setLiveReel(reelGeometry);
  }, [reelGeometry]);

  useEffect(() => {
    setLiveX15(telemetry.fostexX15Telemetry);
    setLiveLineOut(telemetry.masterMeters);
  }, [telemetry.fostexX15Telemetry, telemetry.masterMeters]);

  useEffect(() => {
    if (!subscribeLiveTelemetry) return;
    return subscribeLiveTelemetry((live) => {
      setLiveTransport(live.transport);
      setLiveReel(live.reelGeometry);
      const xt = live.telemetry.fostexX15Telemetry;
      if (xt) {
        setLiveX15({
          ...xt,
          channelMeters: [
            { ...xt.channelMeters[0] },
            { ...xt.channelMeters[1] },
          ],
          channelLedLevels: [...xt.channelLedLevels] as [number, number],
          channelLedPeaks: [...xt.channelLedPeaks] as [number, number],
          feedbackTracks: [...xt.feedbackTracks] as [
            boolean,
            boolean,
            boolean,
            boolean,
          ],
        });
      }
      setLiveLineOut(live.telemetry.masterMeters);
    });
  }, [subscribeLiveTelemetry]);

  const velL = liveReel.supplyAngularVelocityRadPerSec;
  const velR = liveReel.takeUpAngularVelocityRadPerSec;
  const isSpinning = Math.abs(velL) > 1e-4 || Math.abs(velR) > 1e-4;
  const velRef = useRef({ velL, velR });
  velRef.current.velL = velL;
  velRef.current.velR = velR;

  useEffect(() => {
    if (!isSpinning) return;
    let rafId = 0;
    let lastTs = performance.now();
    const radToDeg = 180 / Math.PI;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const { velL: vL, velR: vR } = velRef.current;
      angleLRef.current = (angleLRef.current - vL * dt * radToDeg) % 360;
      angleRRef.current = (angleRRef.current - vR * dt * radToDeg) % 360;
      if (leftSpoolRef.current) {
        leftSpoolRef.current.setAttribute(
          'transform',
          `rotate(${angleLRef.current.toFixed(1)} 72 56)`
        );
      }
      if (rightSpoolRef.current) {
        rightSpoolRef.current.setAttribute(
          'transform',
          `rotate(${angleRRef.current.toFixed(1)} 208 56)`
        );
      }
      if (Math.abs(vL) > 1e-4 || Math.abs(vR) > 1e-4) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isSpinning]);

  const preampModules = useMemo(() => listPreampHardwareModules(), []);
  const eqModules = useMemo(() => listEqualizerHardwareModules(), []);

  const feedbackStatus = useMemo(
    () => detectFostexX15PingPongFeedback(extension),
    [extension]
  );
  const showFeedbackWarning =
    feedbackStatus.active || Boolean(liveX15?.feedbackLoopActive);

  const chA = extension.channels[0];
  const chB = extension.channels[1];
  const chMixA = channels[0];
  const chMixB = channels[1];

  const nominalSpeedMps = 0.047625;
  const relMeters = liveTransport.positionMeters - liveTransport.zeroReferenceMeters;
  const rawCounts = Math.round((relMeters / nominalSpeedMps) * 2.5);
  const absCounts = Math.abs(rawCounts) % 1000;
  const counterText = `${rawCounts < 0 ? '-' : ''}${String(absCounts).padStart(3, '0')}`;

  const mapPackR = (rMeters: number) =>
    17 + Math.max(0, Math.min(1, (rMeters - 0.011) / 0.014)) * 16;
  const supplyPackPx = mapPackR(liveReel.supplyRadiusMeters);
  const takeUpPackPx = mapPackR(liveReel.takeUpRadiusMeters);

  const activeProfile = TAPE_PROFILES[cassette.formulationId] ?? TAPE_PROFILES['tdk-sa'];

  const updateChannelExt = (
    idx: 0 | 1,
    patch: Partial<FostexX15ChannelState>
  ) => {
    onUpdateExtension((prev) => {
      const nextChannels: [FostexX15ChannelState, FostexX15ChannelState] = [
        { ...prev.channels[0] },
        { ...prev.channels[1] },
      ];
      nextChannels[idx] = { ...nextChannels[idx], ...patch };
      return { ...prev, channels: nextChannels };
    });
  };

  const updateMonmix = (trackIdx: 0 | 1 | 2 | 3, patch: { gain?: number; pan?: number }) => {
    onUpdateExtension((prev) => {
      const nextMonmix = [...prev.monmix] as FostexX15SystemSessionExtension['monmix'];
      nextMonmix[trackIdx] = { ...nextMonmix[trackIdx], ...patch };
      return { ...prev, monmix: nextMonmix };
    });
  };

  const handleZeroFeedbackDestinationMonmix = () => {
    onUpdateExtension((prev) => {
      const nextMonmix = [...prev.monmix] as FostexX15SystemSessionExtension['monmix'];
      for (let t = 0; t < 4; t++) {
        if (feedbackStatus.tracks[t]) {
          nextMonmix[t] = { ...nextMonmix[t], gain: 0 };
        }
      }
      return { ...prev, monmix: nextMonmix };
    });
  };

  const handleTrackFileInput = (trackIndex: 0 | 1 | 2 | 3) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onImportTrackFile(trackIndex, file);
  };

  const isRecActive = liveTransport.state === 'RECORD';
  const isRecReady =
    liveTransport.state === 'RECORD_READY' || liveTransport.state === 'RECORD_PAUSE';
  const isPlayActive = liveTransport.state === 'PLAY' || isRecActive;
  const isPauseActive =
    liveTransport.state === 'PAUSE' || liveTransport.state === 'RECORD_PAUSE';
  const isRewActive = liveTransport.state === 'REWIND';
  const isFfActive = liveTransport.state === 'FAST_FORWARD';
  const isStopActive = liveTransport.state === 'STOP';

  const isOffA = chA.inputSelect === 'off';
  const isOffB = chB.inputSelect === 'off';
  const ledLevelA = isOffA
    ? 0
    : Math.max(
        liveX15?.channelLedLevels[0] ?? 0,
        chA.inputSelect !== 'remix' ? (inputSignalLevels[0] ?? 0) * 0.5 : 0
      );
  const ledLevelB = isOffB
    ? 0
    : Math.max(
        liveX15?.channelLedLevels[1] ?? 0,
        chB.inputSelect !== 'remix' ? (inputSignalLevels[1] ?? 0) * 0.5 : 0
      );
  const ledPeakA = isOffA ? 0 : liveX15?.channelLedPeaks[0] ?? ledLevelA;
  const ledPeakB = isOffB ? 0 : liveX15?.channelLedPeaks[1] ?? ledLevelB;
  const meterClipA = !isOffA && Boolean(liveX15?.channelMeters[0]?.clip);
  const meterClipB = !isOffB && Boolean(liveX15?.channelMeters[1]?.clip);

  const renderChannelControlsHeader = (idx: 0 | 1) => {
    const xCh = idx === 0 ? chA : chB;
    const mCh = idx === 0 ? chMixA : chMixB;
    const chLetter = idx === 0 ? 'A' : 'B';
    const isMic = xCh.inputSelect === 'mic';
    const isRemix = xCh.inputSelect === 'remix';
    const isOff = xCh.inputSelect === 'off';
    const preId = xCh.preampModelId ?? 'fostex-x15';
    const eqId = xCh.eqModelId ?? 'fostex-x15';
    const eqMod = resolveEqualizerModuleConfig(eqId);
    const selectorModel = buildChannelInputSelectorModel({
      audioInputDevices,
      audioInputDeviceId: xCh.audioInputDeviceId,
      audioInputChannel: xCh.audioInputChannel,
      defaultChannelFallback: idx + 1,
      availablePhysicalInputs,
      includeTestSynth: true,
    });
    const hasSignal = !isOff && !isRemix && (inputSignalLevels[idx] ?? 0) > 0.008;

    return (
      <div
        data-testid={`x15-channel-${chLetter}-strip`}
        className="rounded-[2px] border border-white/[0.07] bg-[#111216]/80 px-1.5 py-1 flex flex-col gap-1"
      >
        <div className="flex items-center justify-between gap-1 leading-none">
          <div className="flex items-center gap-1">
            <span
              style={{ color: '#e84c22' }}
              className="text-[9.5px] font-display font-extrabold tracking-wider"
            >
              CH {chLetter}
            </span>
            {!isRemix && !isOff && (
              <span
                title={
                  hasSignal
                    ? `Señal entrante activa en Canal ${chLetter}`
                    : `Sin señal entrante detectada en Canal ${chLetter}`
                }
                style={{
                  backgroundColor: hasSignal ? 'var(--case-ok)' : '#252730',
                  boxShadow: hasSignal ? '0 0 5px var(--case-ok)' : undefined,
                }}
                className="inline-block w-1.5 h-1.5 rounded-full"
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => onFocusChannelFx?.(idx)}
            title={`Abrir inserciones y envíos FX C.A.S.E. para Canal ${chLetter}`}
            className="case-drawn-btn px-1 py-0 text-[7.5px] font-mono cursor-pointer leading-tight"
          >
            FX{(channelFxCounts[idx] ?? 0) > 0 ? `(${channelFxCounts[idx]})` : ''}
          </button>
        </div>

        {/* Selector entrada Canal A/B: MIC · LINE · REMIX · OFF (volver a pulsar apaga el canal) */}
        <div
          role="group"
          aria-label={`Selector entrada Canal ${chLetter}`}
          className="case-well grid grid-cols-4 gap-[2px] p-[2px] rounded-[2px]"
        >
          {(['mic', 'line', 'remix', 'off'] as const satisfies readonly X15InputSelect[]).map((mode) => {
            const active = xCh.inputSelect === mode;
            const label =
              mode === 'mic'
                ? 'MIC'
                : mode === 'line'
                  ? 'LINE'
                  : mode === 'remix'
                    ? 'REMIX'
                    : 'OFF';
            return (
              <button
                key={mode}
                type="button"
                data-testid={`x15-ch-${chLetter}-input-${mode}`}
                aria-pressed={active}
                onClick={() => {
                  const nextMode: X15InputSelect =
                    mode === 'off' ? 'off' : active ? 'off' : mode;
                  updateChannelExt(idx, {
                    inputSelect: nextMode,
                    trimDb:
                      nextMode === 'mic'
                        ? Math.max(20, xCh.trimDb || 30)
                        : nextMode === 'line'
                          ? 0
                          : xCh.trimDb,
                  });
                }}
                style={
                  active
                    ? mode === 'off'
                      ? {
                          backgroundColor: '#475569',
                          color: '#f8fafc',
                        }
                      : {
                          backgroundColor: '#e84c22',
                          color: '#170602',
                        }
                    : { color: '#a8a39a' }
                }
                className="py-[1px] text-[7px] font-mono font-bold rounded-[1px] cursor-pointer transition-colors leading-tight"
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Compact Input Source / MIC Gain / PRE & EQ */}
        {isOff ? (
          <div
            data-testid={`x15-ch-${chLetter}-off-banner`}
            style={{ color: '#94a3b8', borderColor: 'rgba(148, 163, 184, 0.3)' }}
            className="text-[7.5px] font-mono px-1 py-[3px] rounded-[2px] border border-dashed leading-tight text-center"
          >
            CANAL {chLetter} OFF (SILENCIADO)
          </div>
        ) : isRemix ? (
          <div
            style={{ color: '#f1962b', borderColor: 'rgba(241, 150, 43, 0.25)' }}
            className="text-[7.5px] font-mono px-1 py-[3px] rounded-[2px] border border-dashed leading-tight text-center"
          >
            BUS REMIX {chLetter} (MONMIX 1–4)
          </div>
        ) : (
          <div className="flex flex-col gap-[3px]">
            <div className="flex items-center gap-1">
              <select
                aria-label={`Fuente física Canal ${chLetter}`}
                value={selectorModel.selectedValue}
                onChange={(e) => {
                  const parsed = parseChannelInputSelectorValue(e.target.value);
                  if (!parsed) return;
                  onChannelAudioInputChange(idx, parsed.deviceId, parsed.inputChannel);
                }}
                className="case-select flex-1 min-w-0 px-1 py-0 text-[7.5px] font-mono truncate cursor-pointer"
              >
                {selectorModel.options.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {selectorModel.isVirtual ? (
                <button
                  type="button"
                  onClick={() => onTriggerSynthNote(idx === 0 ? 220 : 330)}
                  className="case-drawn-btn-accent px-1 py-0 text-[7.5px] font-mono font-bold cursor-pointer shrink-0 leading-tight"
                  title="Disparar nota de prueba al preamplificador"
                >
                  Nota
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onDetectAudioDevices}
                  className="case-drawn-btn px-1 py-0 text-[7.5px] font-mono cursor-pointer shrink-0 leading-tight"
                  title="Conectar o detectar interfaz de audio / micrófono"
                >
                  Placa
                </button>
              )}
            </div>

            {isMic && (
              <div className="flex items-center gap-1.5">
                <span className="text-[7px] font-mono text-[#e84c22] font-bold whitespace-nowrap">
                  MIC +{xCh.trimDb.toFixed(0)}dB
                </span>
                <input
                  type="range"
                  aria-label={`Ganancia MIC Canal ${chLetter}`}
                  min={0}
                  max={40}
                  step={1}
                  value={xCh.trimDb}
                  onPointerDown={() => beginTouch(`ch:${idx + 1}:trimDb`)}
                  onPointerUp={endTouch}
                  onPointerCancel={endTouch}
                  onChange={(e) => updateChannelExt(idx, { trimDb: Number(e.target.value) })}
                  className="case-range flex-1 h-1 cursor-pointer"
                />
              </div>
            )}
          </div>
        )}

        {/* Interchangeable PRE / EQ C.A.S.E. Modules */}
        <div className="grid grid-cols-2 gap-1 pt-[2px] border-t border-white/[0.06]">
          <label className="flex items-center gap-0.5 min-w-0">
            <span className="text-[6.5px] font-mono text-[#9c978d] shrink-0">PRE</span>
            <select
              aria-label={`Módulo PRE Canal ${chLetter}`}
              value={preId}
              onChange={(e) =>
                updateChannelExt(idx, { preampModelId: e.target.value as MachineId })
              }
              className="case-select flex-1 min-w-0 px-1 py-0 text-[7px] font-mono truncate cursor-pointer"
            >
              {preampModules.map((mod) => (
                <option key={mod.modelId} value={mod.modelId}>
                  {mod.shortName}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-0.5 min-w-0">
            <span
              title={`EQ (${eqMod.config.topology === 'two-band-bass-treble' ? '100/10k' : eqMod.shortName})`}
              className="text-[6.5px] font-mono text-[#9c978d] shrink-0"
            >
              EQ
            </span>
            <select
              aria-label={`Módulo EQ Canal ${chLetter}`}
              value={eqId}
              onChange={(e) => {
                const nextEqId = e.target.value as MachineId;
                const nextMod = resolveEqualizerModuleConfig(nextEqId);
                updateChannelExt(idx, {
                  eqModelId: nextEqId,
                  eqLowMidFreqHz:
                    nextMod.config.lowShelfCornerHz?.value ??
                    mCh?.eqLowMidFreqHz ??
                    100,
                  eqMidHighFreqHz:
                    nextMod.config.highShelfCornerHz?.value ??
                    nextMod.config.highPeakCenterHz?.value ??
                    mCh?.eqMidHighFreqHz ??
                    10000,
                });
              }}
              className="case-select flex-1 min-w-0 px-1 py-0 text-[7px] font-mono truncate cursor-pointer"
            >
              {eqModules.map((mod) => (
                <option key={mod.modelId} value={mod.modelId}>
                  {mod.shortName}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="fostex-x15-console-view"
      className="flex-1 flex flex-col min-w-0 machine-faceplate text-[var(--case-face-ink)]"
    >
      {/* Top Matte Charcoal Faceplate Bar */}
      <div
        style={{
          backgroundColor: 'var(--case-faceplate-header)',
          borderBottomColor: '#e84c22',
        }}
        className="px-2.5 py-[2.5px] border-b-[1.5px] flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            style={{ color: '#e84c22' }}
            className="font-display font-extrabold tracking-[0.14em] text-[12.5px] leading-none whitespace-nowrap"
          >
            FOSTEX X-15
          </span>
          <span
            style={{ color: '#b0aba0' }}
            className="text-[8.5px] font-mono truncate"
          >
            MULTITRACKER 1983 · MIXER 4×2 · 1⅞ ips (4,75 cm/s) · 2 CABEZALES
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {hasCustomPreOrEq && onRestoreFactoryPreEq && (
            <button
              type="button"
              onClick={onRestoreFactoryPreEq}
              className="case-drawn-btn px-1.5 py-0 text-[8px] font-mono font-bold cursor-pointer leading-tight"
            >
              PRE/EQ fábrica
            </button>
          )}
          <span
            style={{ color: connectedDeviceSummary ? 'var(--case-ok)' : '#b0aba0' }}
            className="text-[8px] font-mono whitespace-nowrap"
          >
            {connectedDeviceSummary ? `Placa: ${connectedDeviceSummary}` : 'CrO₂ 70 µs'}
          </span>
          <button
            type="button"
            data-testid="x15-dolby-b-toggle"
            aria-pressed={extension.dolbyBEnabled}
            onClick={() =>
              onUpdateExtension((prev) => ({
                ...prev,
                dolbyBEnabled: !prev.dolbyBEnabled,
              }))
            }
            style={
              extension.dolbyBEnabled
                ? {
                    backgroundColor: '#e84c22',
                    color: '#170602',
                    borderColor: '#4a170a',
                  }
                : undefined
            }
            className={`${
              extension.dolbyBEnabled ? 'border rounded-[2px]' : 'case-drawn-btn'
            } px-1.5 py-0 text-[8px] font-mono font-bold cursor-pointer whitespace-nowrap leading-tight`}
            title="Activar o desactivar reducción de ruido Dolby B (Sanyo LA2730)"
          >
            DOLBY B (LA2730): {extension.dolbyBEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Real Ping-Pong Feedback Loop Hazard Banner (Manual Warning) */}
      {showFeedbackWarning && (
        <div
          role="alert"
          data-testid="x15-feedback-warning"
          style={{
            backgroundColor: 'rgba(226, 56, 40, 0.16)',
            borderColor: 'var(--case-danger)',
            color: '#ffd7d2',
          }}
          className="mx-2 mt-1 px-2.5 py-1 rounded-[3px] border flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-mono"
        >
          <span>
            <strong style={{ color: '#ff6c5c' }}>REALIMENTACIÓN PING-PONG DETECTADA:</strong>{' '}
            Pista(s) destino [{feedbackStatus.warningTracks.join(', ')}] con{' '}
            <strong>MONMIX GAIN abierto</strong> mientras el canal graba desde{' '}
            <strong>REMIX</strong> (comportamiento real del manual X-15). Bajá el GAIN MONMIX a 0.
          </span>
          <button
            type="button"
            data-testid="x15-zero-feedback-monmix-btn"
            onClick={handleZeroFeedbackDestinationMonmix}
            style={{
              backgroundColor: 'var(--case-danger)',
              color: 'var(--case-danger-ink)',
            }}
            className="px-2 py-0.5 rounded-[2px] text-[8.5px] font-bold cursor-pointer shrink-0"
          >
            Poner MONMIX destino en 0
          </button>
        </div>
      )}

      {/* Main Two-Half Matte Charcoal Hardware Chassis (Left 4x2 Mixer + Right Deck & Piano Transport) */}
      <div className="p-1.5 grid grid-cols-1 lg:grid-cols-[1.26fr_0.94fr] gap-1.5 flex-1">
        {/* LEFT HALF: Flat Silkscreen Panel matching Photo's Open 4x2 MONMIX + Twin Faders/LED + EQ/REC TRACK */}
        <div className="x15-silkscreen-panel rounded-[3px] p-1.5 flex flex-col justify-between gap-1.5">
          {/* TOP ROW: MONMIX 4 Vertical Columns (1, 2, 3, 4) with GAIN stacked over PAN */}
          <div className="border-b border-[#e84c22]/40 pb-1">
            <div className="grid grid-cols-[54px_repeat(4,1fr)] items-stretch gap-1">
              {/* Left Margin Vermilion Silkscreen Labels (exact match to top-left of photo) */}
              <div className="flex flex-col justify-between py-1 pr-1 border-r border-white/[0.08] text-left leading-none">
                <span className="text-[8px] font-display font-extrabold tracking-wider text-[#e84c22]">
                  MONMIX
                </span>
                <span className="text-[7.5px] font-mono font-bold text-[#e84c22] mt-2">
                  GAIN
                </span>
                <span className="text-[7.5px] font-mono font-bold text-[#e84c22] mt-2">
                  PAN
                </span>
                <span className="text-[6.5px] font-mono text-[#9c978d] mt-1">
                  TAPE IN
                </span>
              </div>

              {extension.monmix.map((mon, tIdx) => {
                const trackNum = (tIdx + 1) as 1 | 2 | 3 | 4;
                const trState = tracks[tIdx];
                const hasAudio = Boolean(trState && trState.recordings.length > 0);
                const isRecArmed = chA.recAssign === trackNum || chB.recAssign === trackNum;
                const isActivelyRec = isRecActive && isRecArmed;
                const isFeedback =
                  feedbackStatus.tracks[tIdx] || Boolean(liveX15?.feedbackTracks[tIdx]);

                return (
                  <div
                    key={trackNum}
                    data-testid={`x15-monmix-track-${trackNum}`}
                    style={{
                      backgroundColor: isFeedback ? 'rgba(226, 56, 40, 0.12)' : 'transparent',
                    }}
                    className="border-r last:border-r-0 border-white/[0.06] pr-1 last:pr-0 flex flex-col items-center gap-[2px]"
                  >
                    <div className="w-full flex items-center justify-between px-0.5 leading-none">
                      <span
                        style={{ color: isFeedback ? '#ff6c5c' : '#e84c22' }}
                        className="text-[9.5px] font-display font-extrabold"
                      >
                        {trackNum}
                      </span>
                      <span
                        style={{
                          color: isFeedback
                            ? 'var(--case-danger)'
                            : isActivelyRec
                            ? 'var(--case-danger)'
                            : hasAudio
                            ? 'var(--case-ok)'
                            : '#878279',
                        }}
                        className="text-[6.5px] font-mono font-bold"
                      >
                        {isFeedback
                          ? 'FB!'
                          : isActivelyRec
                          ? 'REC'
                          : hasAudio
                          ? 'CINTA'
                          : 'VACÍA'}
                      </span>
                    </div>

                    <RotaryKnob
                      label="GAIN"
                      value={mon.gain}
                      min={0}
                      max={1}
                      defaultValue={0.7}
                      step={0.01}
                      capColor={isFeedback ? 'red' : 'dark'}
                      size="xs"
                      darkPanel
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(val) => updateMonmix(tIdx as 0 | 1 | 2 | 3, { gain: val })}
                      onTouchChange={(touched) =>
                        onAutomationTouch?.(`monmix:${trackNum}:gain`, touched)
                      }
                    />

                    <RotaryKnob
                      label="PAN"
                      value={mon.pan}
                      min={-1}
                      max={1}
                      defaultValue={tIdx % 2 === 0 ? -0.6 : 0.6}
                      step={0.05}
                      capColor="dark"
                      size="xs"
                      centerDetent
                      darkPanel
                      formatValue={(v) =>
                        Math.abs(v) < 0.04
                          ? 'C'
                          : v < 0
                          ? `A${Math.round(Math.abs(v) * 10)}`
                          : `B${Math.round(v * 10)}`
                      }
                      onChange={(val) => updateMonmix(tIdx as 0 | 1 | 2 | 3, { pan: val })}
                      onTouchChange={(touched) =>
                        onAutomationTouch?.(`monmix:${trackNum}:pan`, touched)
                      }
                    />

                    <label
                      className="w-full text-center py-0 rounded-[2px] border border-white/10 bg-[#1f2128] hover:bg-[#2a2d36] text-[7px] font-mono text-[#cfc9bd] cursor-pointer leading-[14px]"
                      title={`Importar WAV/MP3 directo en Pista ${trackNum} (TAPE OUT ${trackNum} Pre-MONMIX)`}
                    >
                      Imp P{trackNum}
                      <input
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={handleTrackFileInput(tIdx as 0 | 1 | 2 | 3)}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          {/* LOWER HALF: Left (CH A/B Switches + Twin Faders + Center Dual LED Bridge) | Right (TREBLE/BASS + REC TRACK A/B) */}
          <div className="grid grid-cols-1 md:grid-cols-[1.22fr_0.88fr] gap-2 flex-1">
            {/* Sub-column 1: CH A & B Input Selectors + Twin Faders Flanking Dual Peak LED Bridge */}
            <div className="flex flex-col justify-between gap-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                {renderChannelControlsHeader(0)}
                {renderChannelControlsHeader(1)}
              </div>

              <div className="rounded-[2px] border border-white/[0.07] bg-[#111216]/90 px-1.5 py-1 grid grid-cols-[1fr_72px_1fr] items-center gap-1 flex-1">
                {/* Fader Canal A */}
                <div className="flex flex-col items-center">
                  <LinearFader
                    label="CH A"
                    value={chA.fader}
                    defaultValue={0.7}
                    compact
                    onChange={(val) => updateChannelExt(0, { fader: val })}
                    onTouchChange={(touched) => onAutomationTouch?.('ch:1:fader', touched)}
                  />
                </div>

                {/* Central Vertical Dual -20..+6 dB Peak LED Meter Bridge */}
                <div
                  data-testid="x15-dual-led-meter"
                  style={{ backgroundColor: '#090a0d', borderColor: '#292b34' }}
                  className="h-[134px] rounded-[2px] border p-1 flex flex-col justify-between"
                  title="Medidor LED dual de picos (-20 a +6 dB) de Canales A y B"
                >
                  <div className="flex items-center justify-between text-[7px] font-mono font-bold px-0.5 leading-none">
                    <span style={{ color: meterClipA ? 'var(--case-danger)' : '#e84c22' }}>
                      A
                    </span>
                    <span style={{ color: '#9c978d' }}>dB</span>
                    <span style={{ color: meterClipB ? 'var(--case-danger)' : '#e84c22' }}>
                      B
                    </span>
                  </div>

                  <div className="flex-1 flex flex-col justify-between gap-[2px] py-0.5">
                    {X15_LED_SEGMENTS.map((seg) => {
                      const litA = ledLevelA >= seg.threshold || ledPeakA >= seg.threshold;
                      const litB = ledLevelB >= seg.threshold || ledPeakB >= seg.threshold;
                      return (
                        <div
                          key={seg.id}
                          className="grid grid-cols-[10px_1fr_10px] items-center gap-1 flex-1"
                        >
                          <span
                            data-testid={`x15-led-a-${seg.id}`}
                            data-lit={litA ? 'true' : 'false'}
                            style={{
                              backgroundColor: litA ? seg.color : seg.dim,
                              boxShadow: litA ? `0 0 5px ${seg.color}` : undefined,
                            }}
                            className="block h-full rounded-[1px]"
                          />
                          <span
                            style={{
                              color:
                                seg.id === '+6' || seg.id === '+3' || seg.id === '0'
                                  ? '#e84c22'
                                  : '#9c978d',
                            }}
                            className="text-[6.5px] font-mono font-bold text-center leading-none tabular-nums"
                          >
                            {seg.label}
                          </span>
                          <span
                            data-testid={`x15-led-b-${seg.id}`}
                            data-lit={litB ? 'true' : 'false'}
                            style={{
                              backgroundColor: litB ? seg.color : seg.dim,
                              boxShadow: litB ? `0 0 5px ${seg.color}` : undefined,
                            }}
                            className="block h-full rounded-[1px]"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Fader Canal B */}
                <div className="flex flex-col items-center">
                  <LinearFader
                    label="CH B"
                    value={chB.fader}
                    defaultValue={0.7}
                    compact
                    onChange={(val) => updateChannelExt(1, { fader: val })}
                    onTouchChange={(touched) => onAutomationTouch?.('ch:2:fader', touched)}
                  />
                </div>
              </div>
            </div>

            {/* Sub-column 2: Stacked TREBLE & BASS EQ Knobs + REC TRACK A (1|SAFE|3) & B (2|SAFE|4) */}
            <div className="rounded-[2px] border border-white/[0.07] bg-[#111216]/85 p-1.5 flex flex-col justify-between gap-1">
              <div className="grid grid-cols-2 gap-1.5 flex-1">
                {([0, 1] as const).map((idx) => {
                  const xCh = idx === 0 ? chA : chB;
                  const chLetter = idx === 0 ? 'A' : 'B';
                  const validTracks: readonly [X15RecAssign, X15RecAssign, X15RecAssign] =
                    idx === 0 ? [1, 'safe', 3] : [2, 'safe', 4];

                  return (
                    <div
                      key={chLetter}
                      className="flex flex-col items-center justify-between gap-1 border-r last:border-r-0 border-white/[0.07] pr-1 last:pr-0"
                    >
                      <span className="text-[8px] font-display font-extrabold tracking-widest text-[#e84c22] leading-none">
                        CH {chLetter} EQ
                      </span>

                      <RotaryKnob
                        label="TREBLE"
                        value={xCh.trebleDb}
                        min={-12}
                        max={12}
                        defaultValue={0}
                        step={0.5}
                        capColor="dark"
                        size="sm"
                        centerDetent
                        darkPanel
                        formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}dB`}
                        onChange={(val) => updateChannelExt(idx, { trebleDb: val })}
                        onTouchChange={(touched) =>
                          onAutomationTouch?.(`ch:${idx + 1}:eqMidHighGainDb`, touched)
                        }
                      />

                      <RotaryKnob
                        label="BASS"
                        value={xCh.bassDb}
                        min={-12}
                        max={12}
                        defaultValue={0}
                        step={0.5}
                        capColor="dark"
                        size="sm"
                        centerDetent
                        darkPanel
                        formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}dB`}
                        onChange={(val) => updateChannelExt(idx, { bassDb: val })}
                        onTouchChange={(touched) =>
                          onAutomationTouch?.(`ch:${idx + 1}:eqLowMidGainDb`, touched)
                        }
                      />

                      <div className="w-full flex flex-col items-center gap-0.5 pt-1 border-t border-white/[0.08]">
                        <span className="text-[7.5px] font-display font-bold tracking-wider text-[#e84c22] leading-none">
                          REC TRACK {chLetter}
                        </span>
                        <div
                          role="group"
                          aria-label={`REC TRACK Canal ${chLetter}`}
                          className="case-well grid grid-cols-3 gap-[2px] p-[2px] w-full rounded-[2px]"
                        >
                          {validTracks.map((opt) => {
                            const active = xCh.recAssign === opt;
                            const isSafe = opt === 'safe';
                            return (
                              <button
                                key={String(opt)}
                                type="button"
                                data-testid={`x15-rec-${chLetter}-${opt}`}
                                aria-pressed={active}
                                onClick={() => updateChannelExt(idx, { recAssign: opt })}
                                style={
                                  active
                                    ? {
                                        backgroundColor: isSafe ? '#434754' : '#e23828',
                                        color: '#ffffff',
                                      }
                                    : { color: '#9c978d' }
                                }
                                className="py-[3px] text-[7.5px] font-mono font-bold rounded-[1px] cursor-pointer leading-none"
                              >
                                {isSafe ? 'SAFE' : opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Silkscreen POWER & REC Indicators + LINE OUT Summary */}
              <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/[0.08] text-[7.5px] font-mono leading-none">
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    <span
                      style={{
                        backgroundColor: '#6ec44b',
                        boxShadow: '0 0 5px rgba(110, 196, 75, 0.85)',
                      }}
                      className="inline-block w-1.5 h-1.5 rounded-full"
                    />
                    <span className="text-[#e84c22] font-bold">POWER</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span
                      style={{
                        backgroundColor: isRecActive || isRecReady ? '#ef3324' : '#3d1512',
                        boxShadow:
                          isRecActive || isRecReady ? '0 0 6px rgba(239, 51, 36, 0.9)' : undefined,
                      }}
                      className={`inline-block w-1.5 h-1.5 rounded-full ${
                        isRecReady ? 'case-led-blink' : ''
                      }`}
                    />
                    <span
                      style={{
                        color: isRecActive || isRecReady ? '#ff5748' : '#e84c22',
                      }}
                      className="font-bold"
                    >
                      REC
                    </span>
                  </div>
                </div>
                <span className="text-[#a6a197] tabular-nums">
                  OUT L/R {((liveLineOut[0]?.peak ?? 0) * 100).toFixed(0)}/
                  {((liveLineOut[1]?.peak ?? 0) * 100).toFixed(0)}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT HALF: Ribbed Louver Grille + Recessed Counter + Ruby-Red Acrylic Door + Brand Strip + Phones/Pitch + Piano Keys */}
        <div className="x15-silkscreen-panel rounded-[3px] p-1.5 flex flex-col justify-between gap-1.5">
          {/* Top Ribbed Horizontal Louver Grille with Embedded Mechanical 3-Digit Counter & RESET */}
          <div className="x15-louver-grille rounded-[2px] px-2 py-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-[#121317] px-1.5 py-0.5 rounded-[2px] border border-[#2b2d36]">
              <div
                data-testid="x15-tape-counter"
                style={{ backgroundColor: '#07080a', borderColor: '#252730' }}
                className="px-1.5 py-[1px] rounded-[1px] border font-mono text-[12px] font-bold tracking-[0.22em] tabular-nums text-[#f2eee6] leading-none"
              >
                {counterText}
              </div>
              <button
                type="button"
                onClick={onResetCounter}
                className="px-1.5 py-[2px] rounded-[1px] border border-white/15 bg-[#23252c] hover:bg-[#31343e] text-[7.5px] font-mono text-[#e8e3d8] cursor-pointer leading-none"
                title="Poner contador mecánico a 000"
              >
                RESET
              </button>
            </div>

            <div className="flex items-center gap-1.5 bg-[#121317]/90 px-1.5 py-0.5 rounded-[2px] border border-[#2b2d36]">
              <span className="text-[8px] font-mono text-[#c5c0b5] whitespace-nowrap">
                {activeProfile.shortName} · {cassette.lengthCode}
              </span>
              <button
                type="button"
                onClick={onOpenCassetteDialog}
                className="case-drawn-btn px-1.5 py-0 text-[7.5px] font-mono cursor-pointer leading-tight"
              >
                Cassettes
              </button>
            </div>
          </div>

          {/* Iconic Translucent Ruby-Red Acrylic Cassette Door with Raised Bottom Red Bevel Lip */}
          <div
            data-testid="x15-red-cassette-door"
            className="x15-cassette-red-door rounded-[3px] p-1 flex flex-col gap-0 relative overflow-hidden"
          >
            <svg
              viewBox="0 0 280 108"
              className="w-full h-[102px] block"
              aria-label="Ventana acrílica roja de cassette Fostex X-15"
            >
              <rect
                x="14"
                y="6"
                width="252"
                height="96"
                rx="5"
                fill="rgba(16, 11, 12, 0.88)"
                stroke="rgba(255, 175, 160, 0.22)"
                strokeWidth="1.2"
              />
              <rect
                x="34"
                y="13"
                width="212"
                height="21"
                rx="2"
                fill="rgba(235, 222, 208, 0.88)"
              />
              <text
                x="42"
                y="26"
                fill="#1b1413"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="bold"
              >
                {cassette.shellState.label.slice(0, 20)} · {cassette.lengthCode} · CrO₂ 70µs
              </text>

              <rect
                x="34"
                y="37"
                width="212"
                height="44"
                rx="4"
                fill="#0b0808"
                stroke="#3a1c19"
                strokeWidth="1"
              />

              <circle
                cx="72"
                cy="56"
                r={supplyPackPx}
                fill="#221514"
                stroke="#412422"
                strokeWidth="1"
              />
              <g ref={leftSpoolRef}>
                <circle cx="72" cy="56" r="13" fill="#d8ccc2" stroke="#181212" strokeWidth="1.5" />
                <circle cx="72" cy="56" r="6.5" fill="#181212" />
                {HUB_TEETH.map((deg) => (
                  <rect
                    key={deg}
                    x="70.8"
                    y="44.5"
                    width="2.4"
                    height="5"
                    fill="#181212"
                    transform={`rotate(${deg} 72 56)`}
                  />
                ))}
              </g>

              <circle
                cx="208"
                cy="56"
                r={takeUpPackPx}
                fill="#221514"
                stroke="#412422"
                strokeWidth="1"
              />
              <g ref={rightSpoolRef}>
                <circle cx="208" cy="56" r="13" fill="#d8ccc2" stroke="#181212" strokeWidth="1.5" />
                <circle cx="208" cy="56" r="6.5" fill="#181212" />
                {HUB_TEETH.map((deg) => (
                  <rect
                    key={deg}
                    x="206.8"
                    y="44.5"
                    width="2.4"
                    height="5"
                    fill="#181212"
                    transform={`rotate(${deg} 208 56)`}
                  />
                ))}
              </g>

              <polygon
                points="46,100 234,100 226,86 54,86"
                fill="#171111"
                stroke="rgba(255, 150, 130, 0.24)"
              />
              <text
                x="140"
                y="95.5"
                textAnchor="middle"
                fill="rgba(255, 224, 214, 0.82)"
                fontSize="6.8"
                fontFamily="monospace"
              >
                1⅞ ips · 3180/70 µs · ±0.10% W&amp;F
              </text>
            </svg>

            {/* Signature Sculpted Ruby-Red Acrylic Lower Grip Lip */}
            <div aria-hidden="true" className="x15-cassette-red-lip h-[11px] -mx-1 -mb-1" />
          </div>

          {/* Signature Matte Charcoal Brand Strip Directly Under Cassette Door */}
          <div className="x15-brand-strip rounded-[2px] px-2.5 py-[3px] flex items-center justify-between gap-2">
            <span className="px-1.5 py-[1px] border border-white/35 text-[7.5px] font-mono font-bold tracking-wider text-[#e9e4d8] leading-none">
              DOLBY B NR
            </span>
            <span className="text-[9.5px] font-display font-bold tracking-[0.14em] text-[#ece7dc] leading-none">
              X-15 MULTITRACKER
            </span>
            <span
              style={{ color: '#e84c22' }}
              className="text-[12px] font-display font-extrabold tracking-[0.12em] leading-none"
            >
              FOSTEX
            </span>
          </div>

          {/* Independent PHONES LEVEL + PITCH ±15% */}
          <div className="rounded-[2px] border border-white/[0.07] bg-[#111216]/85 px-2 py-1 grid grid-cols-[auto_1fr] items-center gap-3">
            <RotaryKnob
              label="PHONES"
              value={extension.phonesLevel}
              min={0}
              max={1}
              defaultValue={0}
              step={0.01}
              capColor="dark"
              size="sm"
              darkPanel
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={onSetPhonesLevel}
              onTouchChange={(touched) => onAutomationTouch?.('master:phonesLevel', touched)}
            />

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[8px] font-mono">
                <span style={{ color: '#e84c22' }} className="font-bold">
                  PITCH (±15 %)
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="tabular-nums font-bold text-[#f1ede4]">
                    {liveTransport.pitchFraction >= 0 ? '+' : ''}
                    {(liveTransport.pitchFraction * 100).toFixed(1)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onSetPitch(0)}
                    className="case-drawn-btn px-1 py-0 text-[7px] cursor-pointer leading-tight"
                  >
                    0%
                  </button>
                </div>
              </div>
              <input
                type="range"
                aria-label="Control de Pitch ±15%"
                data-testid="x15-pitch-slider"
                min={-0.15}
                max={0.15}
                step={0.005}
                value={liveTransport.pitchFraction}
                onChange={(e) => onSetPitch(Number(e.target.value))}
                className="case-range w-full cursor-pointer"
              />
              <div className="flex items-center justify-between text-[7px] font-mono text-[#9c978d]">
                <span>-15%</span>
                <span>1⅞ ips (4,75 cm/s)</span>
                <span>+15%</span>
              </div>
            </div>
          </div>

          {/* Sculpted Mechanical Piano Keys Seated in Dark Recessed Keywell */}
          <div className="rounded-[2px] bg-[#0a0b0e] border border-[#22242c] p-1 grid grid-cols-[1.35fr_repeat(5,1fr)] gap-1">
            <button
              type="button"
              data-testid="transport-record-btn"
              aria-pressed={isRecActive || isRecReady}
              onClick={onRecord}
              onContextMenu={(e) => {
                e.preventDefault();
                onRecordReady();
              }}
              className={`x15-piano-key py-2 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                isRecActive || isRecReady ? 'x15-piano-key-pressed' : ''
              }`}
              title="Iniciar grabación en las pistas seleccionadas (clic derecho: armar Record Ready)"
            >
              <span
                style={{
                  backgroundColor: isRecActive || isRecReady ? '#ff3a29' : '#631d17',
                  boxShadow: isRecActive ? '0 0 6px #ff3a29' : undefined,
                }}
                className="w-3 h-[4px] rounded-full"
              />
              <span
                style={{ color: '#e84c22' }}
                className="text-[8.5px] font-display font-extrabold tracking-wider"
              >
                RECORD
              </span>
            </button>

            <button
              type="button"
              data-testid="transport-play-btn"
              aria-pressed={isPlayActive}
              onClick={onPlay}
              className={`x15-piano-key py-2 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                isPlayActive ? 'x15-piano-key-pressed' : ''
              }`}
            >
              <span
                style={{
                  backgroundColor: isPlayActive ? '#6ec44b' : '#263820',
                  boxShadow: isPlayActive ? '0 0 5px #6ec44b' : undefined,
                }}
                className="w-2.5 h-[4px] rounded-full"
              />
              <span className="text-[8px] font-display font-bold">PLAY</span>
            </button>

            <button
              type="button"
              data-testid="transport-rew-btn"
              aria-pressed={isRewActive}
              onClick={onRewind}
              className={`x15-piano-key py-2 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                isRewActive ? 'x15-piano-key-pressed' : ''
              }`}
            >
              <span
                style={{ backgroundColor: isRewActive ? '#f1962b' : '#2f3139' }}
                className="w-2.5 h-[4px] rounded-full"
              />
              <span className="text-[7.5px] font-display font-bold">REWIND</span>
            </button>

            <button
              type="button"
              data-testid="transport-ff-btn"
              aria-pressed={isFfActive}
              onClick={onFastForward}
              className={`x15-piano-key py-2 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                isFfActive ? 'x15-piano-key-pressed' : ''
              }`}
            >
              <span
                style={{ backgroundColor: isFfActive ? '#f1962b' : '#2f3139' }}
                className="w-2.5 h-[4px] rounded-full"
              />
              <span className="text-[8px] font-display font-bold">FFWD</span>
            </button>

            <button
              type="button"
              data-testid="transport-stop-btn"
              aria-pressed={isStopActive}
              onClick={onStop}
              className={`x15-piano-key py-2 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                isStopActive ? 'x15-piano-key-pressed' : ''
              }`}
            >
              <span
                style={{ backgroundColor: isStopActive ? '#e3ddd1' : '#2f3139' }}
                className="w-2.5 h-[4px] rounded-full"
              />
              <span className="text-[8px] font-display font-bold">STOP</span>
            </button>

            <button
              type="button"
              data-testid="transport-pause-btn"
              aria-pressed={isPauseActive}
              onClick={onPause}
              className={`x15-piano-key py-2 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                isPauseActive ? 'x15-piano-key-pressed' : ''
              }`}
            >
              <span
                style={{ backgroundColor: isPauseActive ? '#f1962b' : '#2f3139' }}
                className="w-2.5 h-[4px] rounded-full"
              />
              <span className="text-[8px] font-display font-bold">PAUSE</span>
            </button>
          </div>

          {recordingError && (
            <div
              role="alert"
              style={{
                backgroundColor: 'rgba(226, 56, 40, 0.16)',
                borderColor: 'var(--case-danger)',
                color: '#ffd7d2',
              }}
              className="px-2 py-0.5 rounded-[3px] border text-[9px] font-mono"
            >
              {recordingError}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Full-Width Tape Timeline & Track Activity Scrubber */}
      <div className="px-1.5 pb-1">
        <TapeTimelinePanel
          cassette={cassette}
          transport={liveTransport}
          subscribeLiveTelemetry={subscribeLiveTelemetry}
          tracks={tracks}
          signalActivity={signalActivity}
          loop={loop}
          loopError={loopError}
          nominalSpeedMetersPerSec={0.047625}
          counterDigits={3}
          onSeekMeters={onSeekMeters}
          onSetLoopIn={onSetLoopIn}
          onSetLoopOut={onSetLoopOut}
          onClearLoop={onClearLoop}
          onToggleLoop={onToggleLoop}
          variant="clarion"
        />
      </div>
    </div>
  );
};
