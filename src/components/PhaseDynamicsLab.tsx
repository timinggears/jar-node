/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Physical Ring-Down, Hysteresis & Classical Reservoir Verification Lab
 * Strictly hardware-only for ring-down / hysteresis captures (zero simulated traces).
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Activity,
  RotateCcw,
  Layers,
  Trash2,
  AlertTriangle,
  Power,
  Waves,
  CheckCircle2,
  Gauge,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { SystemStats } from '../types';
import {
  evaluatePhysicsBudget,
  fitRingdownDecay,
  analyzeHysteresis,
  formatSci,
  formatFreq,
  Q_BENCHMARKS,
  type RingdownRun,
  type HysteresisRun,
  type SampleTag,
} from '../utils/physicsBudget';

interface PhaseDynamicsLabProps {
  stats: SystemStats;
  carrierBias: number;
  socket?: Socket | null;
  hardwareConnected?: boolean;
  onLog?: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onTuneBias?: (val: number) => void;
  onOpenAttestation?: () => void;
  onOpenQiskitLab?: () => void;
}

const STORAGE_RD_KEY = 'jar_hw_ringdown_runs_v1';
const STORAGE_HYST_KEY = 'jar_hw_hysteresis_runs_v1';

const SAMPLE_TAG_LABELS: Record<SampleTag, string> = {
  empty: 'Empty vessel (coil only)',
  oil_only: 'Vessel + oil only',
  oil_carbon: 'Vessel + oil + carbon',
  custom: 'Custom sample',
};

const TRACE_COLORS: Record<SampleTag, string> = {
  empty: '#94a3b8',
  oil_only: '#38bdf8',
  oil_carbon: '#2dd4bf',
  custom: '#f59e0b',
};

export default function PhaseDynamicsLab({
  stats,
  carrierBias,
  socket = null,
  hardwareConnected = false,
  onLog,
  onOpenQiskitLab,
}: PhaseDynamicsLabProps) {
  // Software leaky-integrator model selector
  const [model, setModel] = useState<'modified' | 'original'>(stats.phaseModel || 'modified');
  const [driveActive, setDriveActive] = useState<boolean>(true);

  const [liveMemory, setLiveMemory] = useState<number>(stats.memoryStick || 0);
  const [livePhaseOut, setLivePhaseOut] = useState<number>(stats.phaseOut || 18.0);
  const [liveCoherence, setLiveCoherence] = useState<number>(stats.coherence || 0);

  // First-principles physics checker state (defaulting to actual Pico coil frequency: 28 kHz)
  const [checkFreqHz, setCheckFreqHz] = useState<number>(
    stats.frequency >= 1000 ? stats.frequency : 28000
  );
  const [checkTauMs, setCheckTauMs] = useState<number>(1.0);
  const [checkTempK, setCheckTempK] = useState<number>(300);

  // Real hardware ring-down & hysteresis state
  const [sampleTag, setSampleTag] = useState<SampleTag>('empty');
  const [isWaitingRd, setIsWaitingRd] = useState<boolean>(false);
  const [isWaitingHyst, setIsWaitingHyst] = useState<boolean>(false);
  const [testNotice, setTestNotice] = useState<{ kind: 'error' | 'info' | 'ok'; text: string } | null>(null);

  const [ringdownRuns, setRingdownRuns] = useState<RingdownRun[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_RD_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((r: RingdownRun) => r.source === 'hardware')
        : [];
    } catch {
      return [];
    }
  });

  const [hysteresisRuns, setHysteresisRuns] = useState<HysteresisRun[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_HYST_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((r: HysteresisRun) => r.source === 'hardware')
        : [];
    } catch {
      return [];
    }
  });

  const sampleTagRef = useRef<SampleTag>(sampleTag);
  sampleTagRef.current = sampleTag;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RD_KEY, JSON.stringify(ringdownRuns.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [ringdownRuns]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HYST_KEY, JSON.stringify(hysteresisRuns.slice(0, 8)));
    } catch {
      // ignore storage quota errors
    }
  }, [hysteresisRuns]);

  // Listen for real Pico hardware captures
  useEffect(() => {
    if (!socket) return;

    const onRingdown = (payload: {
      driveFreqHz: number;
      samples: Array<{ tMs: number; v: number }>;
      timestamp?: number;
      source?: string;
    }) => {
      if (payload?.source !== 'hardware' || !Array.isArray(payload.samples) || payload.samples.length < 4) {
        return;
      }
      setIsWaitingRd(false);
      const tag = sampleTagRef.current;
      const fit = fitRingdownDecay(payload.samples, payload.driveFreqHz || 28000);
      const peakV = Math.max(...payload.samples.map(p => p.v));
      const baselineV = payload.samples.slice(-Math.max(3, Math.floor(payload.samples.length * 0.2)))
        .reduce((acc, p) => acc + p.v, 0) / Math.max(3, Math.floor(payload.samples.length * 0.2));

      const run: RingdownRun = {
        id: `hw-rd-${Date.now()}`,
        timestamp: payload.timestamp || Date.now(),
        tag,
        label: SAMPLE_TAG_LABELS[tag],
        source: 'hardware',
        driveFreqHz: payload.driveFreqHz,
        baselineV,
        peakV,
        samples: payload.samples,
        fit,
      };
      setRingdownRuns(prev => [run, ...prev].slice(0, 12));
      setTestNotice({
        kind: 'ok',
        text: `Captured ${payload.samples.length} raw GP26 samples (${formatFreq(payload.driveFreqHz)}). Fitted tau: ${fit.tauMs !== null ? `${fit.tauMs.toFixed(3)} ms` : 'no clear exponential decay'}.`,
      });
      onLog?.(`[RINGDOWN] Captured real GP26 trace (${SAMPLE_TAG_LABELS[tag]}).`, 'success');
    };

    const onHysteresis = (payload: {
      driveFreqHz: number;
      up: Array<{ dutyPct: number; v: number }>;
      down: Array<{ dutyPct: number; v: number }>;
      timestamp?: number;
      source?: string;
    }) => {
      if (payload?.source !== 'hardware' || !Array.isArray(payload.up) || !Array.isArray(payload.down)) {
        return;
      }
      setIsWaitingHyst(false);
      const tag = sampleTagRef.current;
      const analysis = analyzeHysteresis(payload.up, payload.down);
      const run: HysteresisRun = {
        id: `hw-hyst-${Date.now()}`,
        timestamp: payload.timestamp || Date.now(),
        tag,
        source: 'hardware',
        driveFreqHz: payload.driveFreqHz,
        up: payload.up,
        down: payload.down,
        ...analysis,
      };
      setHysteresisRuns(prev => [run, ...prev].slice(0, 8));
      setTestNotice({
        kind: 'ok',
        text: `Captured hysteresis sweep at ${formatFreq(payload.driveFreqHz)} (max gap ${analysis.maxGapV.toFixed(4)} V).`,
      });
      onLog?.(`[HYST_SWEEP] Captured real sweep (${SAMPLE_TAG_LABELS[tag]}).`, 'success');
    };

    const onTestError = (err: { test?: string; message?: string }) => {
      setIsWaitingRd(false);
      setIsWaitingHyst(false);
      setTestNotice({
        kind: 'error',
        text: err?.message || 'Hardware test failed.',
      });
    };

    socket.on('hardware:ringdown_data', onRingdown);
    socket.on('hardware:hysteresis_data', onHysteresis);
    socket.on('hardware:test_error', onTestError);
    return () => {
      socket.off('hardware:ringdown_data', onRingdown);
      socket.off('hardware:hysteresis_data', onHysteresis);
      socket.off('hardware:test_error', onTestError);
    };
  }, [socket, onLog]);

  const handleRunRingdown = () => {
    if (!socket || !hardwareConnected) {
      setTestNotice({
        kind: 'error',
        text: 'No live Pico connected. Plug in your Pico (or start local_bridge.py) to run a real GP26 ring-down capture.',
      });
      return;
    }
    setIsWaitingRd(true);
    setTestNotice({
      kind: 'info',
      text: `Sending RINGDOWN command to Pico for "${SAMPLE_TAG_LABELS[sampleTag]}"...`,
    });
    socket.emit('hardware:ringdown_test');
  };

  const handleRunHysteresis = () => {
    if (!socket || !hardwareConnected) {
      setTestNotice({
        kind: 'error',
        text: 'No live Pico connected. Plug in your Pico (or start local_bridge.py) to run a real PWM hysteresis sweep.',
      });
      return;
    }
    setIsWaitingHyst(true);
    setTestNotice({
      kind: 'info',
      text: `Sending HYST_SWEEP command to Pico for "${SAMPLE_TAG_LABELS[sampleTag]}"...`,
    });
    socket.emit('hardware:hysteresis_sweep');
  };

  const physicsCheck = useMemo(
    () => evaluatePhysicsBudget(checkFreqHz, checkTauMs, checkTempK),
    [checkFreqHz, checkTauMs, checkTempK]
  );

  // Canvas history for software filter view
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<
    Array<{
      t: number;
      instant: number;
      memory: number;
      phaseOut: number;
      driveOn: boolean;
    }>
  >([]);

  const handleSwitchModel = async (newModel: 'modified' | 'original') => {
    setModel(newModel);
    try {
      const res = await fetch('/api/physics/phase-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: newModel }),
      });
      if (res.ok) {
        onLog?.(`[PHASE_FILTER]: Switched software equation to ${newModel.toUpperCase()}`, 'info');
      }
    } catch {
      // ignore network error
    }
  };

  const statsRef = useRef(stats);
  statsRef.current = stats;
  const hardwareConnectedRef = useRef(hardwareConnected);
  hardwareConnectedRef.current = hardwareConnected;
  const liveMemoryRef = useRef(liveMemory);
  liveMemoryRef.current = liveMemory;

  // Software leaky-integrator view using REAL elapsed dt (no fake sensor generator when offline)
  useEffect(() => {
    let animId: number;
    let localMemory = liveMemoryRef.current;
    let lastRenderTime = performance.now();
    let lastStateUpdateTime = performance.now();

    const tick = (timestamp: number) => {
      const elapsedMs = timestamp - lastRenderTime;
      if (elapsedMs < 32) {
        animId = requestAnimationFrame(tick);
        return;
      }
      const dtSec = Math.max(0.001, Math.min(0.25, elapsedMs / 1000));
      lastRenderTime = timestamp;

      const currentStats = statsRef.current;
      const isLive = hardwareConnectedRef.current;
      const t = Date.now() / 1000;

      // Only feed real incoming sensor values when connected; hold 0 when offline
      const v = isLive && driveActive ? (currentStats.vNodal || 0) : 0;
      const jit = isLive && driveActive ? (currentStats.jitter || 0) : 0;

      let instant = 0;
      let pOut = 18.0;
      let coh = 0;

      if (model === 'original') {
        const shimmer = 30.0 + jit * 45.0;
        const osc = isLive && driveActive ? 15.0 * Math.sin(2.0 * Math.PI * 35.0 * t) : 0;
        const rawLegacy = v * 98.0 - 0.27 * shimmer + osc;
        pOut = isLive && driveActive
          ? Math.max(8.0, Math.min(28.0, 18.0 + 10.0 * Math.tanh(rawLegacy / 45.0)))
          : 18.0;
        coh = isLive ? Math.max(0.01, 0.95 - Math.abs(pOut - 18.0) / 20.0) : 0;
        localMemory = 0;
      } else {
        const shimmer = 22.0 + jit * 38.0;
        instant = isLive && driveActive ? (v - 0.68) * 42.0 - 0.15 * shimmer : 0;

        // Real-time exponential leaky integrator: tau = 40 ms (active), 250 ms (decaying)
        const tauSec = isLive && driveActive ? 0.040 : 0.250;
        const alpha = 1.0 - Math.exp(-dtSec / tauSec);
        localMemory += alpha * (instant - localMemory);

        if (localMemory < -25.0) {
          localMemory += (1.0 - Math.exp(-dtSec / 0.025)) * (-15.0 - localMemory);
        } else if (localMemory > 35.0) {
          localMemory += (1.0 - Math.exp(-dtSec / 0.033)) * (25.0 - localMemory);
        }
        localMemory = Math.max(-32.0, Math.min(38.0, localMemory));

        const osc = isLive && driveActive ? 6.0 * Math.sin(2.0 * Math.PI * 28.0 * t) : 0;
        const rawSwing = 0.45 * instant + 0.35 * localMemory + 0.20 * osc;
        pOut = Math.max(8.0, Math.min(28.0, 18.0 + 10.0 * Math.tanh(rawSwing / 20.0)));
        coh = isLive ? 0.98 - (Math.abs(pOut - 18.0) / 10.0) * 0.05 : 0;
      }

      if (timestamp - lastStateUpdateTime > 200) {
        lastStateUpdateTime = timestamp;
        setLiveMemory(localMemory);
        setLivePhaseOut(pOut);
        setLiveCoherence(coh);
      }

      if (isLive) {
        const hist = historyRef.current;
        hist.push({ t, instant, memory: localMemory, phaseOut: pOut, driveOn: driveActive });
        if (hist.length > 240) hist.shift();
      }

      drawOscilloscope(isLive);
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [model, driveActive]);

  const drawOscilloscope = (isLive: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    const midY = h / 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    const hist = historyRef.current;
    if (!isLive && hist.length < 2) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for live Pico GP26 telemetry — no simulated trace generated', w / 2, midY - 4);
      ctx.textAlign = 'start';
      return;
    }

    if (hist.length < 2) return;

    const drawTrace = (
      getVal: (pt: (typeof hist)[0]) => number,
      color: string,
      lw: number,
      scaleY: number
    ) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      for (let i = 0; i < hist.length; i++) {
        const x = (i / (hist.length - 1)) * w;
        const y = midY - getVal(hist[i]) * scaleY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    if (model === 'modified') {
      drawTrace(pt => pt.instant, 'rgba(56, 189, 248, 0.65)', 1.25, h / 140);
      drawTrace(pt => pt.memory, '#f472b6', 1.75, h / 110);
    }
    drawTrace(pt => pt.phaseOut, '#2dd4bf', 2, h / 125);
  };

  // Ring-down overlay SVG bounds
  const rdChart = useMemo(() => {
    if (ringdownRuns.length === 0) return null;
    const maxT = Math.max(...ringdownRuns.flatMap(r => r.samples.map(s => s.tMs)), 1);
    const maxV = Math.max(...ringdownRuns.flatMap(r => r.samples.map(s => s.v)), 0.5);
    const minV = Math.min(...ringdownRuns.flatMap(r => r.samples.map(s => s.v)), 0);
    const spanV = Math.max(0.1, maxV - minV);
    return { maxT, minV, spanV };
  }, [ringdownRuns]);

  const latestHyst = hysteresisRuns[0] || null;
  const emptyBaselineRun = ringdownRuns.find(r => r.tag === 'empty');

  return (
    <div className="flex flex-col h-full bg-[#07090e] text-slate-200 font-sans text-xs overflow-y-auto p-4 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Waves className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-sm font-semibold text-white tracking-tight">
              Classical Reservoir Check &amp; Live Ring-Down Bench
            </h2>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 max-w-2xl">
            Hardware-only measurements on GP14 (28–105 kHz PWM) and GP26 (raw ADC). No synthetic waveforms or simulated fallback traces.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-[11px] font-mono tabular-nums">
          <span className={hardwareConnected ? 'text-emerald-400' : 'text-amber-400'}>
            {hardwareConnected ? '● Live Pico connected' : '▲ Pico offline'}
          </span>
          {stats.frequency > 0 && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-300">{formatFreq(stats.frequency)}</span>
            </>
          )}
          {onOpenQiskitLab && (
            <button
              onClick={onOpenQiskitLab}
              className="px-3 py-1.5 rounded border border-slate-700 hover:border-cyan-500/60 text-slate-200 hover:text-cyan-300 text-[11px] font-sans whitespace-nowrap cursor-pointer transition-colors"
            >
              Open Circuit Model
            </button>
          )}
        </div>
      </div>

      {/* SECTION 1: LIVE HARDWARE RING-DOWN & HYSTERESIS */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-white">
              01. Hardware Ring-Down &amp; Hysteresis Captures
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Compare Empty vessel, Oil only, and Oil + carbon to separate real jar relaxation from coil decay or thermal drift.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sampleTag}
              onChange={(e) => setSampleTag(e.target.value as SampleTag)}
              className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
              aria-label="Sample label"
            >
              <option value="empty">Empty vessel (coil only)</option>
              <option value="oil_only">Vessel + oil only</option>
              <option value="oil_carbon">Vessel + oil + carbon</option>
              <option value="custom">Custom sample</option>
            </select>

            <button
              onClick={handleRunRingdown}
              disabled={isWaitingRd}
              className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              {isWaitingRd ? 'Sampling GP26...' : 'Run Ring-Down'}
            </button>

            <button
              onClick={handleRunHysteresis}
              disabled={isWaitingHyst}
              className="px-3 py-1.5 rounded border border-slate-700 hover:border-cyan-500/60 disabled:opacity-50 text-slate-200 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              {isWaitingHyst ? 'Sweeping PWM...' : 'Run Hysteresis Sweep'}
            </button>

            {(ringdownRuns.length > 0 || hysteresisRuns.length > 0) && (
              <button
                onClick={() => {
                  setRingdownRuns([]);
                  setHysteresisRuns([]);
                  setTestNotice(null);
                }}
                className="px-2.5 py-1.5 rounded border border-slate-800 hover:border-rose-500/50 text-slate-400 hover:text-rose-300 text-[11px] flex items-center gap-1 cursor-pointer"
                title="Clear saved hardware captures"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {testNotice && (
          <div
            className={`px-3 py-2 rounded border text-[11px] flex items-center gap-2 ${
              testNotice.kind === 'error'
                ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                : testNotice.kind === 'ok'
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            {testNotice.kind === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : testNotice.kind === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Activity className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{testNotice.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Ring-Down SVG Chart */}
          <div className="lg:col-span-2 bg-slate-950/70 border border-slate-800 rounded p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-200">Post-Drive Ring-Down (Raw GP26 Voltage)</span>
              <span className="font-mono text-slate-400 tabular-nums">
                {ringdownRuns.length} capture{ringdownRuns.length === 1 ? '' : 's'}
              </span>
            </div>

            {rdChart ? (
              <svg viewBox="0 0 640 200" className="w-full h-48 bg-[#05070b] rounded border border-slate-800/80">
                {[0, 0.25, 0.5, 0.75, 1].map(f => (
                  <line
                    key={f}
                    x1="44"
                    x2="624"
                    y1={16 + f * 156}
                    y2={16 + f * 156}
                    stroke="rgba(148,163,184,0.12)"
                    strokeWidth="1"
                  />
                ))}
                <text x="8" y="22" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                  {(rdChart.minV + rdChart.spanV).toFixed(2)}V
                </text>
                <text x="8" y="174" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                  {rdChart.minV.toFixed(2)}V
                </text>
                <text x="44" y="191" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                  0 ms
                </text>
                <text x="624" y="191" textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                  {rdChart.maxT.toFixed(1)} ms
                </text>
                {ringdownRuns.slice(0, 6).map((run, idx) => {
                  const pts = run.samples
                    .map(s => {
                      const x = 44 + (s.tMs / rdChart.maxT) * 580;
                      const y = 172 - ((s.v - rdChart.minV) / rdChart.spanV) * 156;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polyline
                      key={run.id}
                      fill="none"
                      stroke={TRACE_COLORS[run.tag]}
                      strokeWidth={idx === 0 ? 2 : 1.3}
                      strokeOpacity={idx === 0 ? 1 : 0.7}
                      strokeDasharray={run.tag === 'empty' ? '4 3' : undefined}
                      points={pts}
                    />
                  );
                })}
              </svg>
            ) : (
              <div className="h-48 rounded border border-dashed border-slate-800 bg-[#05070b] flex flex-col items-center justify-center text-center px-6">
                <p className="text-slate-300 text-xs font-medium">No hardware ring-down captures yet</p>
                <p className="text-slate-500 text-[11px] mt-1 max-w-md">
                  Connect your Pico running the updated <span className="font-mono text-slate-400">code.py</span>, pick a sample label above, and click Run Ring-Down to capture raw GP26 decay after PWM cutoff.
                </p>
              </div>
            )}
          </div>

          {/* Hysteresis SVG Plot */}
          <div className="bg-slate-950/70 border border-slate-800 rounded p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-200">Amplitude Hysteresis Loop</span>
              {latestHyst && (
                <span className={`font-mono text-[10px] ${latestHyst.hysteresisDetected ? 'text-cyan-400' : 'text-slate-400'}`}>
                  {latestHyst.hysteresisDetected ? 'Gap detected' : 'No clear gap'}
                </span>
              )}
            </div>

            {latestHyst ? (
              <>
                <svg viewBox="0 0 280 160" className="w-full h-36 bg-[#05070b] rounded border border-slate-800/80">
                  {(() => {
                    const allV = [...latestHyst.up, ...latestHyst.down].map(p => p.v);
                    const minV = Math.min(...allV, 0);
                    const maxV = Math.max(...allV, 0.5);
                    const span = Math.max(0.05, maxV - minV);
                    const toPts = (arr: Array<{ dutyPct: number; v: number }>) =>
                      arr
                        .map(p => {
                          const x = 32 + ((p.dutyPct - 10) / 80) * 236;
                          const y = 138 - ((p.v - minV) / span) * 120;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                    return (
                      <>
                        <polyline fill="none" stroke="#38bdf8" strokeWidth="1.8" points={toPts(latestHyst.up)} />
                        <polyline fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeDasharray="4 3" points={toPts(latestHyst.down)} />
                        <text x="32" y="152" fill="#94a3b8" fontSize="8" fontFamily="monospace">10% duty</text>
                        <text x="268" y="152" textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">90% duty</text>
                      </>
                    );
                  })()}
                </svg>
                <div className="grid grid-cols-2 gap-2 text-[10px] font-mono tabular-nums text-slate-400">
                  <div>Max gap: <span className="text-slate-200">{latestHyst.maxGapV.toFixed(4)} V</span></div>
                  <div>Mean gap: <span className="text-slate-200">{latestHyst.meanGapV.toFixed(4)} V</span></div>
                  <div className="col-span-2 text-slate-500">
                    Solid: up sweep · Dashed: down sweep ({SAMPLE_TAG_LABELS[latestHyst.tag]})
                  </div>
                </div>
              </>
            ) : (
              <div className="h-48 rounded border border-dashed border-slate-800 bg-[#05070b] flex flex-col items-center justify-center text-center px-4">
                <p className="text-slate-300 text-xs font-medium">No sweep captured yet</p>
                <p className="text-slate-500 text-[11px] mt-1">
                  Sweeps coil PWM duty 10% → 90% → 10% on live hardware to test for true bistability or hysteresis.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Comparison Table of Real Captures */}
        {ringdownRuns.length > 0 && (
          <div className="overflow-x-auto bg-slate-950/70 border border-slate-800 rounded">
            <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-sans text-[10px] uppercase tracking-wider">
                  <th className="py-2 px-3">Sample</th>
                  <th className="py-2 px-3">Drive</th>
                  <th className="py-2 px-3">Fitted tau</th>
                  <th className="py-2 px-3">vs Empty</th>
                  <th className="py-2 px-3">Equiv Q</th>
                  <th className="py-2 px-3">R²</th>
                  <th className="py-2 px-3">Tail Drift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ringdownRuns.map((run) => {
                  const deltaTau =
                    emptyBaselineRun && run.fit.tauMs !== null && emptyBaselineRun.fit.tauMs !== null
                      ? run.fit.tauMs - emptyBaselineRun.fit.tauMs
                      : null;
                  return (
                    <tr key={run.id}>
                      <td className="py-2 px-3 font-sans text-slate-200">{run.label}</td>
                      <td className="py-2 px-3 text-slate-300">{formatFreq(run.driveFreqHz)}</td>
                      <td className="py-2 px-3 text-cyan-300">
                        {run.fit.tauMs !== null ? `${run.fit.tauMs.toFixed(3)} ms` : '—'}
                      </td>
                      <td className="py-2 px-3 text-slate-300">
                        {run.tag === 'empty'
                          ? 'Baseline'
                          : deltaTau !== null
                          ? `${deltaTau >= 0 ? '+' : ''}${deltaTau.toFixed(3)} ms`
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-slate-300">
                        {run.fit.equivalentQ !== null ? formatSci(run.fit.equivalentQ, 2) : '—'}
                      </td>
                      <td className="py-2 px-3 text-slate-300">{run.fit.rSquared.toFixed(3)}</td>
                      <td className={`py-2 px-3 ${run.fit.driftWarning ? 'text-amber-400' : 'text-slate-400'}`}>
                        {run.fit.tailDriftVPerSec >= 0 ? '+' : ''}
                        {run.fit.tailDriftVPerSec.toFixed(3)} V/s
                        {run.fit.driftWarning ? ' ▲ Drift/low fit' : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SECTION 2: FIRST-PRINCIPLES PHYSICS CHECK */}
      <section className="space-y-3 pt-2 border-t border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="text-xs font-semibold text-white">
              02. First-Principles Regime Check (kHz vs GHz)
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setCheckFreqHz(28000);
                setCheckTauMs(1.0);
                setCheckTempK(300);
              }}
              className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer whitespace-nowrap ${
                checkFreqHz === 28000
                  ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-200'
                  : 'border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              28 kHz (Pico coil)
            </button>
            <button
              onClick={() => {
                setCheckFreqHz(105000);
                setCheckTauMs(1.0);
                setCheckTempK(300);
              }}
              className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer whitespace-nowrap ${
                checkFreqHz === 105000
                  ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-200'
                  : 'border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              105 kHz (Max coil)
            </button>
            <button
              onClick={() => {
                setCheckFreqHz(28e9);
                setCheckTauMs(1.0);
                setCheckTempK(300);
              }}
              className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer whitespace-nowrap ${
                checkFreqHz === 28e9
                  ? 'border-amber-500/70 bg-amber-950/40 text-amber-200'
                  : 'border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              28 GHz (Critique check)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="bg-slate-950/70 border border-slate-800 rounded p-2.5 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Frequency (Hz)</span>
            <input
              type="number"
              value={checkFreqHz}
              min={1}
              onChange={(e) => setCheckFreqHz(Math.max(1, Number(e.target.value) || 1))}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono tabular-nums text-white"
            />
          </label>
          <label className="bg-slate-950/70 border border-slate-800 rounded p-2.5 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Target Lifetime tau (ms)</span>
            <input
              type="number"
              value={checkTauMs}
              min={0.0001}
              step={0.1}
              onChange={(e) => setCheckTauMs(Math.max(0.0001, Number(e.target.value) || 0.1))}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono tabular-nums text-white"
            />
          </label>
          <label className="bg-slate-950/70 border border-slate-800 rounded p-2.5 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Temperature (K)</span>
            <input
              type="number"
              value={checkTempK}
              min={0.01}
              step={10}
              onChange={(e) => setCheckTempK(Math.max(0.01, Number(e.target.value) || 300))}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono tabular-nums text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono tabular-nums">
          <div className="bg-slate-950/70 border border-slate-800 rounded p-3">
            <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">Thermal Ratio kT / (hf)</div>
            <div className="text-xl font-semibold text-white mt-1">{formatSci(physicsCheck.thermalRatio, 2)}</div>
            <div className="text-[11px] font-sans text-slate-400 mt-1">{physicsCheck.regimeLabel}</div>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded p-3">
            <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">Required Q = 2pi f tau</div>
            <div
              className={`text-xl font-semibold mt-1 ${
                physicsCheck.qSeverity === 'extreme'
                  ? 'text-rose-400'
                  : physicsCheck.qSeverity === 'challenging'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            >
              {formatSci(physicsCheck.requiredQ, 2)}
            </div>
            <div className="text-[11px] font-sans text-slate-400 mt-1">
              {formatSci(physicsCheck.cyclesInTau, 1)} cycles in {checkTauMs} ms
            </div>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded p-3">
            <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">Assessment</div>
            <p className="text-[11px] font-sans text-slate-300 mt-1 leading-relaxed">
              {physicsCheck.qBenchmarkComparison}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-[10px] text-slate-400">
          {Q_BENCHMARKS.map((b) => (
            <div key={b.label} className="bg-slate-950/50 border border-slate-800/70 rounded px-2.5 py-2">
              <div className="text-slate-300">{b.label}</div>
              <div className="font-mono text-slate-400 mt-0.5 tabular-nums">Q ~ {b.range}</div>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 3: SOFTWARE LEAKY INTEGRATOR (REAL dt) */}
      <section className="space-y-3 pt-2 border-t border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-400 shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-white">
                03. Software Signal Filter (Real Elapsed dt)
              </h3>
              <p className="text-[11px] text-slate-400">
                Classical software smoothing applied to incoming GP26 readings (tau = 40 ms drive-on, 250 ms drive-off). Not physical jar memory.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-900 rounded border border-slate-800">
              <button
                onClick={() => handleSwitchModel('modified')}
                className={`px-2.5 py-1 rounded text-[11px] cursor-pointer whitespace-nowrap ${
                  model === 'modified' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                With Integrator
              </button>
              <button
                onClick={() => handleSwitchModel('original')}
                className={`px-2.5 py-1 rounded text-[11px] cursor-pointer whitespace-nowrap ${
                  model === 'original' ? 'bg-slate-800 text-amber-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <RotateCcw className="w-3 h-3 inline mr-1" />
                No Integrator
              </button>
            </div>

            <button
              onClick={() => setDriveActive(prev => !prev)}
              className={`px-2.5 py-1.5 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                driveActive
                  ? 'border-slate-700 text-slate-200 hover:border-rose-500/50'
                  : 'border-rose-500/50 bg-rose-950/30 text-rose-200'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {driveActive ? 'Gate Input Off' : 'Gate Input On'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono tabular-nums">
          <div className="bg-slate-950/70 border border-slate-800 rounded p-2.5">
            <div className="text-[10px] font-sans uppercase text-slate-400">Filtered Phase-Out</div>
            <div className="text-lg text-cyan-300 font-semibold mt-0.5">
              {hardwareConnected ? `${livePhaseOut.toFixed(2)} deg` : '—'}
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800 rounded p-2.5">
            <div className="text-[10px] font-sans uppercase text-slate-400">Software Integrator State</div>
            <div className="text-lg text-pink-300 font-semibold mt-0.5">
              {model === 'modified' ? `${liveMemory >= 0 ? '+' : ''}${liveMemory.toFixed(2)}` : '0.00 (off)'}
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800 rounded p-2.5">
            <div className="text-[10px] font-sans uppercase text-slate-400">Raw GP26 Voltage</div>
            <div className="text-lg text-white font-semibold mt-0.5">
              {hardwareConnected ? `${(stats.vNodal || 0).toFixed(4)} V` : 'Offline'}
            </div>
          </div>
        </div>

        <div className="bg-[#05070b] border border-slate-800 rounded p-2">
          <canvas ref={canvasRef} width={880} height={144} className="w-full h-36 block" />
          <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-500 px-1 pt-1 font-mono">
            <span>Teal: Phase-Out · Pink: Integrator (tau = 40 ms) · Blue: Instant input</span>
            <span>B+(t) is display-only software reference; not sent to GP14 coil</span>
          </div>
        </div>
      </section>
    </div>
  );
}
