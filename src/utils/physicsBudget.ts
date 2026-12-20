/**
 * First-principles physics checks, ring-down decay fitting, and hysteresis analysis
 * for verifying kHz vs GHz claims and classical reservoir behavior.
 */

export const PLANCK_H = 6.62607015e-34; // J·s
export const BOLTZMANN_KB = 1.380649e-23; // J/K

export interface PhysicsCheckResult {
  frequencyHz: number;
  temperatureK: number;
  targetTauMs: number;
  thermalRatio: number; // kT / (h f)
  photonEnergyEv: number;
  thermalEnergyEv: number;
  requiredQ: number; // 2 * pi * f * tau
  cyclesInTau: number; // f * tau
  regimeLabel: 'Classical oscillator' | 'Intermediate / borderline' | 'Quantum-capable (kT < hf)';
  qBenchmarkComparison: string;
  qSeverity: 'normal' | 'challenging' | 'extreme';
}

export const Q_BENCHMARKS = [
  { label: 'Room-temp graphene plasmons', range: '10 – 100', logMin: 1, logMax: 2 },
  { label: 'Damped kHz coil / RC dielectric', range: '10 – 1,000', logMin: 1, logMax: 3 },
  { label: 'Room-temp metal cavity', range: '10⁴ – 10⁵', logMin: 4, logMax: 5 },
  { label: 'Cryogenic superconducting cavity', range: '10⁸ – 10¹⁰', logMin: 8, logMax: 10 },
];

export function evaluatePhysicsBudget(
  frequencyHz: number,
  targetTauMs: number,
  temperatureK: number = 300
): PhysicsCheckResult {
  const safeF = Math.max(1, frequencyHz);
  const safeTauS = Math.max(1e-9, targetTauMs / 1000);
  const safeT = Math.max(0.01, temperatureK);

  const hf = PLANCK_H * safeF;
  const kT = BOLTZMANN_KB * safeT;
  const thermalRatio = kT / hf;
  const eCharge = 1.602176634e-19;
  const photonEnergyEv = hf / eCharge;
  const thermalEnergyEv = kT / eCharge;

  const requiredQ = 2 * Math.PI * safeF * safeTauS;
  const cyclesInTau = safeF * safeTauS;

  let regimeLabel: PhysicsCheckResult['regimeLabel'] = 'Classical oscillator';
  if (thermalRatio < 0.5) {
    regimeLabel = 'Quantum-capable (kT < hf)';
  } else if (thermalRatio < 5) {
    regimeLabel = 'Intermediate / borderline';
  }

  let qBenchmarkComparison = '';
  let qSeverity: PhysicsCheckResult['qSeverity'] = 'normal';

  if (requiredQ <= 1e3) {
    qBenchmarkComparison =
      'Ordinary for classical RC relaxation, dielectric polarization, or a modest damped coil.';
    qSeverity = 'normal';
  } else if (requiredQ <= 1e5) {
    qBenchmarkComparison =
      'Achievable in a room-temperature metal cavity or low-loss dielectric resonator, but far above room-temp graphene plasmons (Q ~ 10–100).';
    qSeverity = 'challenging';
  } else if (requiredQ <= 1e7) {
    qBenchmarkComparison =
      'Exceeds typical room-temperature metal cavities; requires specialized ultra-low-loss dielectric resonator or slow non-resonant barrier mechanism.';
    qSeverity = 'challenging';
  } else {
    qBenchmarkComparison =
      'Only seen in cryogenic superconducting cavities (Q ~ 10⁸–10¹⁰) — roughly 6–7 orders of magnitude above room-temp graphene plasmons (Q ~ 10–100).';
    qSeverity = 'extreme';
  }

  return {
    frequencyHz: safeF,
    temperatureK: safeT,
    targetTauMs,
    thermalRatio,
    photonEnergyEv,
    thermalEnergyEv,
    requiredQ,
    cyclesInTau,
    regimeLabel,
    qBenchmarkComparison,
    qSeverity,
  };
}

export interface RingdownSample {
  tMs: number;
  v: number;
}

export type SampleTag = 'empty' | 'oil_only' | 'oil_carbon' | 'custom';

export interface RingdownRun {
  id: string;
  timestamp: number;
  tag: SampleTag;
  label: string;
  source: 'hardware' | 'model_reference';
  driveFreqHz: number;
  baselineV: number;
  peakV: number;
  samples: RingdownSample[];
  fit: RingdownFit;
}

export interface RingdownFit {
  tauMs: number | null;
  rSquared: number;
  equivalentQ: number | null;
  amplitudeV: number;
  tailDriftVPerSec: number;
  driftWarning: boolean;
  validPoints: number;
}

export function fitRingdownDecay(
  samples: RingdownSample[],
  driveFreqHz: number
): RingdownFit {
  if (samples.length < 6) {
    return {
      tauMs: null,
      rSquared: 0,
      equivalentQ: null,
      amplitudeV: 0,
      tailDriftVPerSec: 0,
      driftWarning: false,
      validPoints: 0,
    };
  }

  const tailCount = Math.max(3, Math.floor(samples.length * 0.2));
  const tailSlice = samples.slice(-tailCount);
  const baselineV = tailSlice.reduce((s, p) => s + p.v, 0) / tailSlice.length;

  const lateStart = Math.max(0, Math.floor(samples.length * 0.65));
  const lateSlice = samples.slice(lateStart);
  let tailDriftVPerSec = 0;
  if (lateSlice.length >= 3) {
    const meanT = lateSlice.reduce((s, p) => s + p.tMs, 0) / lateSlice.length;
    const meanV = lateSlice.reduce((s, p) => s + p.v, 0) / lateSlice.length;
    let num = 0;
    let den = 0;
    for (const p of lateSlice) {
      const dt = p.tMs - meanT;
      num += dt * (p.v - meanV);
      den += dt * dt;
    }
    if (den > 1e-9) {
      tailDriftVPerSec = (num / den) * 1000;
    }
  }

  const maxResidual = Math.max(...samples.map(p => Math.abs(p.v - baselineV)));
  const noiseFloor = Math.max(0.008, maxResidual * 0.06);

  const fitPts: Array<{ t: number; lnY: number }> = [];
  for (const p of samples) {
    const r = Math.abs(p.v - baselineV);
    if (r > noiseFloor) {
      fitPts.push({ t: p.tMs, lnY: Math.log(r) });
    }
    if (fitPts.length >= 4 && r <= noiseFloor) break;
  }

  if (fitPts.length < 3) {
    return {
      tauMs: null,
      rSquared: 0,
      equivalentQ: null,
      amplitudeV: maxResidual,
      tailDriftVPerSec,
      driftWarning: Math.abs(tailDriftVPerSec) > 0.25,
      validPoints: fitPts.length,
    };
  }

  const meanT = fitPts.reduce((s, p) => s + p.t, 0) / fitPts.length;
  const meanY = fitPts.reduce((s, p) => s + p.lnY, 0) / fitPts.length;

  let cov = 0;
  let varT = 0;
  let varY = 0;
  for (const p of fitPts) {
    const dt = p.t - meanT;
    const dy = p.lnY - meanY;
    cov += dt * dy;
    varT += dt * dt;
    varY += dy * dy;
  }

  if (varT < 1e-9) {
    return {
      tauMs: null,
      rSquared: 0,
      equivalentQ: null,
      amplitudeV: maxResidual,
      tailDriftVPerSec,
      driftWarning: Math.abs(tailDriftVPerSec) > 0.25,
      validPoints: fitPts.length,
    };
  }

  const slope = cov / varT;
  const intercept = meanY - slope * meanT;
  const rSquared = varY > 1e-9 ? Math.max(0, Math.min(1, (cov * cov) / (varT * varY))) : 0;

  if (slope >= -1e-6) {
    return {
      tauMs: null,
      rSquared,
      equivalentQ: null,
      amplitudeV: maxResidual,
      tailDriftVPerSec,
      driftWarning: true,
      validPoints: fitPts.length,
    };
  }

  const tauMs = -1 / slope;
  const equivalentQ = 2 * Math.PI * driveFreqHz * (tauMs / 1000);

  return {
    tauMs,
    rSquared,
    equivalentQ,
    amplitudeV: Math.exp(intercept),
    tailDriftVPerSec,
    driftWarning: Math.abs(tailDriftVPerSec) > 0.25 || rSquared < 0.75,
    validPoints: fitPts.length,
  };
}

export interface HysteresisPoint {
  dutyPct: number;
  v: number;
}

export interface HysteresisRun {
  id: string;
  timestamp: number;
  tag: SampleTag;
  source: 'hardware' | 'model_reference';
  driveFreqHz: number;
  up: HysteresisPoint[];
  down: HysteresisPoint[];
  meanGapV: number;
  maxGapV: number;
  loopArea: number;
  hysteresisDetected: boolean;
}

export function analyzeHysteresis(
  up: HysteresisPoint[],
  down: HysteresisPoint[],
  noiseThresholdV: number = 0.02
): { meanGapV: number; maxGapV: number; loopArea: number; hysteresisDetected: boolean } {
  if (up.length < 2 || down.length < 2) {
    return { meanGapV: 0, maxGapV: 0, loopArea: 0, hysteresisDetected: false };
  }

  const downMap = new Map<number, number>();
  for (const pt of down) downMap.set(Math.round(pt.dutyPct), pt.v);

  let gapSum = 0;
  let maxGapV = 0;
  let matched = 0;
  const gaps: Array<{ x: number; d: number }> = [];

  for (const pt of up) {
    const key = Math.round(pt.dutyPct);
    const dVal = downMap.get(key);
    if (dVal !== undefined) {
      const gap = Math.abs(dVal - pt.v);
      gapSum += gap;
      if (gap > maxGapV) maxGapV = gap;
      gaps.push({ x: pt.dutyPct, d: dVal - pt.v });
      matched++;
    }
  }

  if (matched === 0) {
    return { meanGapV: 0, maxGapV: 0, loopArea: 0, hysteresisDetected: false };
  }

  let area = 0;
  gaps.sort((a, b) => a.x - b.x);
  for (let i = 1; i < gaps.length; i++) {
    const dx = Math.abs(gaps[i].x - gaps[i - 1].x);
    area += 0.5 * (Math.abs(gaps[i].d) + Math.abs(gaps[i - 1].d)) * dx;
  }

  const meanGapV = gapSum / matched;
  return {
    meanGapV,
    maxGapV,
    loopArea: area,
    hysteresisDetected: maxGapV > noiseThresholdV && meanGapV > noiseThresholdV * 0.5,
  };
}

export function buildModelReferenceRingdown(
  tag: SampleTag,
  driveFreqHz: number
): RingdownRun {
  const tauTargetMs =
    tag === 'empty' ? 0.45 : tag === 'oil_only' ? 1.35 : tag === 'oil_carbon' ? 2.8 : 1.5;
  const baselineV = tag === 'empty' ? 0.14 : tag === 'oil_only' ? 0.18 : 0.21;
  const amplitudeV = tag === 'empty' ? 1.25 : tag === 'oil_only' ? 1.38 : 1.52;
  const driftRate = tag === 'oil_carbon' ? 0.004 : 0.001;

  const samples: RingdownSample[] = [];
  const totalMs = 12;
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const tMs = (i / steps) * totalMs;
    const ripple = Math.sin(tMs * 2.4 + i * 0.17) * 0.007;
    const v = baselineV + amplitudeV * Math.exp(-tMs / tauTargetMs) + driftRate * tMs + ripple;
    samples.push({ tMs: Number(tMs.toFixed(3)), v: Number(Math.max(0, v).toFixed(4)) });
  }

  const fit = fitRingdownDecay(samples, driveFreqHz);
  const label =
    tag === 'empty'
      ? 'Empty vessel (coil only)'
      : tag === 'oil_only'
      ? 'Vessel + oil only'
      : tag === 'oil_carbon'
      ? 'Vessel + oil + carbon'
      : 'Custom sample';

  return {
    id: `ref-${tag}-${Date.now()}`,
    timestamp: Date.now(),
    tag,
    label,
    source: 'model_reference',
    driveFreqHz,
    baselineV,
    peakV: baselineV + amplitudeV,
    samples,
    fit,
  };
}

export function buildModelReferenceHysteresis(
  tag: SampleTag,
  driveFreqHz: number
): HysteresisRun {
  const up: HysteresisPoint[] = [];
  const down: HysteresisPoint[] = [];
  const width = tag === 'empty' ? 0.0 : tag === 'oil_only' ? 0.025 : 0.11;

  for (let duty = 10; duty <= 90; duty += 10) {
    const x = duty / 100;
    const base = 0.25 + 1.65 * Math.pow(x, 1.15);
    const upV = base - width * Math.sin(Math.PI * ((duty - 10) / 80));
    up.push({ dutyPct: duty, v: Number(upV.toFixed(4)) });
  }
  for (let duty = 90; duty >= 10; duty -= 10) {
    const x = duty / 100;
    const base = 0.25 + 1.65 * Math.pow(x, 1.15);
    const downV = base + width * Math.sin(Math.PI * ((duty - 10) / 80));
    down.push({ dutyPct: duty, v: Number(downV.toFixed(4)) });
  }

  const analysis = analyzeHysteresis(up, down);
  return {
    id: `ref-hyst-${tag}-${Date.now()}`,
    timestamp: Date.now(),
    tag,
    source: 'model_reference',
    driveFreqHz,
    up,
    down,
    ...analysis,
  };
}

export function formatSci(n: number, digits: number = 2): string {
  if (!isFinite(n)) return '—';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e4 || abs < 1e-2) {
    return n.toExponential(digits);
  }
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

export function formatFreq(hz: number): string {
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(2)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  return `${hz.toFixed(0)} Hz`;
}
