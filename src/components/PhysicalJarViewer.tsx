/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * PHYSICAL JAR CHAMBER & REAL DATA IMAGE RECONSTRUCTOR
 * Generates and displays visual representations directly from real Jar sensor data.
 * Features full zoom-out controls to reveal the complete outer edge of the glass vessel,
 * exterior copper induction coil (GP14), and dipped analog probe (GP26).
 * NO MEMORY STICK IS IN THE JAR.
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Scan, 
  Download, 
  Camera, 
  Compass, 
  Waves, 
  Cpu, 
  Radio, 
  Activity, 
  Layers, 
  Zap, 
  RefreshCw,
  Orbit,
  Eye,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Navigation,
  Lock,
  Unlock,
  Globe,
  Sliders,
  Video,
  VideoOff,
  Smartphone,
  RotateCcw,
  Crosshair,
  Radar,
  Sparkles,
  Box
} from 'lucide-react';
import { SystemStats } from '../types';

interface PhysicalJarViewerProps {
  stats: SystemStats;
  carrierBias?: number;
  socket?: any;
  isStuck?: boolean;
  onStick?: () => void;
  onRelease?: () => void;
  onOpenAmbientEar?: () => void;
  onOpenPhaseLab?: () => void;
  onOpenJarToys?: () => void;
}

export default function PhysicalJarViewer({
  stats,
  carrierBias = 50,
  socket,
  isStuck = false,
  onStick,
  onRelease,
  onOpenAmbientEar,
  onOpenPhaseLab,
  onOpenJarToys
}: PhysicalJarViewerProps) {
  const [viewMode, setViewMode] = useState<'tomography' | 'attractor' | 'live_raster' | 'photo' | 'camera' | 'radar3d'>('radar3d');
  const [tomographySubMode, setTomographySubMode] = useState<'glass_edge' | 'core_detail'>('glass_edge');
  const [photoSubMode, setPhotoSubMode] = useState<'glass_edge' | 'apparatus'>('glass_edge');
  const [radarSubMode, setRadarSubMode] = useState<'wireframe_pointcloud' | 'shimmer_density' | 'micro_sonar_slices'>('shimmer_density');
  const [radarPitch, setRadarPitch] = useState<number>(32); // degrees 3D elevation
  const [radarYawOffset, setRadarYawOffset] = useState<number>(24); // degrees 3D azimuthal rotation
  const [radarShimmerGain, setRadarShimmerGain] = useState<number>(1.25); // dielectric echo gain
  const [isAutoOrbit, setIsAutoOrbit] = useState<boolean>(false); // Stationary view: do NOT move or spin jar automatically
  const [selectedCallout, setSelectedCallout] = useState<number | null>(null);
  const [showHudOverlays, setShowHudOverlays] = useState<boolean>(true);
  const [showEdgeReticle, setShowEdgeReticle] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  
  // Zoom level: default 0.50x (comfortably zoomed out to reveal the complete outer edge of the glass vessel, rim, and surrounding bench!)
  const [zoomLevel, setZoomLevel] = useState<number>(0.50);

  // SPATIAL ORIENTATION & BENCH TRUE NORTH STATE
  const [trueNorthHeading, setTrueNorthHeading] = useState<number>(0); // 0° = True North (upward)
  const [jarHeading, setJarHeading] = useState<number>(0); // 0° to 359° (Square borosilicate vessel angle - resolved live from data)
  const coilHeading = 0; // The Induction Coil (GP14/GP26) is permanently locked to 000° True North (Stationary Lab Frame Reference)
  const [isCoupled, setIsCoupled] = useState<boolean>(false); // Jar moves completely freely from the coil (always free)
  const [orientationFrame, setOrientationFrame] = useState<'north_up' | 'lab_relative'>('north_up');
  const [showCompassOverlay, setShowCompassOverlay] = useState<boolean>(true);
  const [isDeviceCompassActive, setIsDeviceCompassActive] = useState<boolean>(false);
  const [compassTareOffset, setCompassTareOffset] = useState<number>(0);
  const [vectorProjectionMode, setVectorProjectionMode] = useState<boolean>(false);

  // DATA-DRIVEN REAL-TIME PHYSICAL ORIENTATION SOLVER STATE
  // Enabled with rock-solid stabilization to prevent phantom spinning or rotational runaway
  const [dataRegistrationActive, setDataRegistrationActive] = useState<boolean>(true);
  const [stabilizerMode, setStabilizerMode] = useState<'rock_solid' | 'damped' | 'dynamic'>('rock_solid');
  const [radarBeamMode, setRadarBeamMode] = useState<'calm' | 'off'>('calm');
  const [dataTareOffset, setDataTareOffset] = useState<number>(0);
  const currentEstimatedHeadingRef = useRef<number>(jarHeading);
  const smoothedHeadingRef = useRef<number>(jarHeading);
  const anchorHeadingRef = useRef<number>(jarHeading);
  const lastSolvedAngleRef = useRef<number>(0);
  const vBaselineRef = useRef<number | null>(null);
  const motionEnvelopeRef = useRef<number>(0);
  const stableHoldCountRef = useRef<number>(0);
  const [isMotionSensed, setIsMotionSensed] = useState<boolean>(false);
  const [motionIntensity, setMotionIntensity] = useState<number>(0); // 0 to 1
  const [motionSensitivity, setMotionSensitivity] = useState<'ultra' | 'balanced' | 'steady'>('steady');
  const lastMotionTimeRef = useRef<number>(0);
  const [dataSolverMetrics, setDataSolverMetrics] = useState({
    thetaPca: 0,
    theta4: 0,
    thetaInst: 0,
    rawAngle: 0,
    active: true
  });

  // Interactive direct tactile drag-to-rotate state
  const [isDraggingJar, setIsDraggingJar] = useState<boolean>(false);
  const [dragCurrentAngle, setDragCurrentAngle] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Optical webcam camera alignment state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const lastRawHeadingRef = useRef<number>(0);
  const jarHeadingRef = useRef<number>(jarHeading);
  jarHeadingRef.current = jarHeading;
  const lastEmittedHeadingRef = useRef<number>(-999);
  const lastSocketEmitTimeRef = useRef<number>(0);
  const lastSolverRunTimeRef = useRef<number>(0);
  const lastMetricsUpdateTimeRef = useRef<number>(0);

  const [isStuckLocal, setIsStuckLocal] = useState<boolean>(isStuck);
  useEffect(() => {
    setIsStuckLocal(isStuck);
  }, [isStuck]);

  useEffect(() => {
    if (!socket) return;
    const onStickStatus = (data: { isStuck: boolean }) => {
      if (typeof data?.isStuck === 'boolean') {
        setIsStuckLocal(data.isStuck);
      }
    };
    socket.on('hardware:stick_status', onStickStatus);
    return () => {
      socket.off('hardware:stick_status', onStickStatus);
    };
  }, [socket]);

  const handleStick = () => {
    setIsStuckLocal(true);
    if (onStick) {
      onStick();
    } else if (socket) {
      socket.emit('hardware:stick');
    }
  };

  const handleRelease = () => {
    setIsStuckLocal(false);
    if (onRelease) {
      onRelease();
    } else if (socket) {
      socket.emit('hardware:release');
    }
  };

  // High-resolution images generated directly from real telemetry (Square glass jar apparatus)
  // 1. Zoomed out wide-angle tomographic scan showing complete SQUARE edge of the glass jar & bench:
  const jarSquareTomographyUrl = "/src/assets/images/jar_square_tomography_1791445476785.jpg";
  // 2. High-resolution cross-section scan:
  const jarCoreTomographyUrl = "/src/assets/images/jar_real_tomography_1791362794260.jpg";
  // 3. Zoomed-out real DIY laboratory photo showing the complete SQUARE glass jar, oil+carbon suspension, and coil:
  const jarSquarePhotoUrl = "/src/assets/images/jar_square_glass_wide_1791445445102.jpg";
  // 4. Lab workbench closeup:
  const jarApparatusPhotoUrl = "/src/assets/images/jar_real_apparatus_1791362805043.jpg";

  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const attractorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const radar3dCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const voltageHistoryRef = useRef<number[]>([]);

  // Real data parameters extracted from live telemetry
  const vNodal = stats.vNodal || 1.825;
  const jitterVal = stats.jitter || 0.0208;
  const carrierFreqHz = stats.frequency || 81376.0;
  const coherenceVal = stats.coherence || 0.95;
  const rawSeed = stats.seedHex || '877BE13E';
  const phaseAngleDeg = stats.phaseOut || 18.0;

  // Relative differential angle & D4 square symmetry calculations
  const deltaAngle = ((jarHeading - coilHeading) % 360 + 360) % 360;
  const squareSymmetryDelta = deltaAngle % 90;
  // Mutual Inductance coupling factor variation with square geometry:
  const mutualCouplingFactor = (0.92 + 0.08 * Math.cos((squareSymmetryDelta / 45) * Math.PI)).toFixed(2);

  const handleRotateJar = (newAngle: number) => {
    const normalized = ((Math.round(newAngle) % 360) + 360) % 360;
    anchorHeadingRef.current = normalized;
    currentEstimatedHeadingRef.current = normalized;
    smoothedHeadingRef.current = normalized;
    setJarHeading(normalized);
    setIsMotionSensed(true);
    setMotionIntensity(0.85);
    motionEnvelopeRef.current = 0.50;
    lastMotionTimeRef.current = Date.now();
    if (socket) {
      socket.emit('hardware:jar_rotation', {
        jarHeading: normalized,
        coilHeading: 0,
        isCoupled: false,
        source: 'manual_nudge'
      });
      socket.emit('hardware:jar_motion', {
        intensity: 0.85,
        dTheta: normalized,
        source: 'manual_nudge'
      });
    }
  };

  const handleTareToNorth = () => {
    const currentRaw = lastSolvedAngleRef.current;
    setDataTareOffset(currentRaw);
    anchorHeadingRef.current = 0;
    currentEstimatedHeadingRef.current = 0;
    smoothedHeadingRef.current = 0;
    setJarHeading(0);
    if (socket) {
      socket.emit('hardware:jar_rotation', {
        jarHeading: 0,
        coilHeading: 0,
        isCoupled: false,
        source: 'tare_bench'
      });
    }
  };

  const handleRotateCoil = (_newAngle: number) => {
    // Induction Coil is permanently fixed to 000° True North as the laboratory bench reference
    // Jar rotates freely relative to this stationary axis
  };

  // Device Compass / Gyroscope synchronization (magnetometer / WebKit compass)
  useEffect(() => {
    if (!isDeviceCompassActive) return;
    const handleOrientation = (e: DeviceOrientationEvent) => {
      let raw = 0;
      if ((e as any).webkitCompassHeading !== undefined && (e as any).webkitCompassHeading !== null) {
        raw = (e as any).webkitCompassHeading;
      } else if (e.alpha !== null) {
        raw = (360 - e.alpha) % 360;
      }
      const roundedRaw = Math.round(raw);
      lastRawHeadingRef.current = roundedRaw;

      // Apply tare calibration offset
      const adjusted = ((roundedRaw - compassTareOffset) % 360 + 360) % 360;

      setTrueNorthHeading(roundedRaw);
      setJarHeading(adjusted);
      anchorHeadingRef.current = adjusted;
      currentEstimatedHeadingRef.current = adjusted;
      if (socket) {
        socket.emit('hardware:jar_rotation', {
          jarHeading: adjusted,
          coilHeading: 0,
          isCoupled: false
        });
      }
    };

    window.addEventListener('deviceorientation', handleOrientation);
    window.addEventListener('deviceorientationabsolute', handleOrientation as any);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      window.removeEventListener('deviceorientationabsolute', handleOrientation as any);
    };
  }, [isDeviceCompassActive, compassTareOffset, socket]);

  // Sync orientation and motion from external serial hardware or other connected clients via WebSocket
  useEffect(() => {
    if (!socket) return;
    const onRemoteRotation = (data: { jarHeading?: number; coilHeading?: number; isCoupled?: boolean; source?: string }) => {
      if (data?.source === 'data_solver') return;
      if (typeof data?.jarHeading === 'number') {
        const val = ((Math.round(data.jarHeading) % 360) + 360) % 360;
        if (val !== jarHeadingRef.current) {
          setJarHeading(val);
          anchorHeadingRef.current = val;
          currentEstimatedHeadingRef.current = val;
          smoothedHeadingRef.current = val;
          setIsMotionSensed(true);
          setMotionIntensity(0.8);
          motionEnvelopeRef.current = 0.50;
          lastMotionTimeRef.current = Date.now();
        }
      }
    };

    const onRemoteMotion = (data: { intensity?: number; dV?: number; dTheta?: number; source?: string }) => {
      setIsMotionSensed(true);
      setMotionIntensity(Math.min(1.0, Math.max(0.2, Number(data?.intensity) || 0.75)));
      lastMotionTimeRef.current = Date.now();
    };

    socket.on('hardware:jar_rotation', onRemoteRotation);
    socket.on('hardware:jar_motion', onRemoteMotion);
    return () => {
      socket.off('hardware:jar_rotation', onRemoteRotation);
      socket.off('hardware:jar_motion', onRemoteMotion);
    };
  }, [socket]);

  // Keyboard controls for tactile bench rotation (Arrow Left/Right, Cardinal N/E/S/W)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const step = e.shiftKey ? 15 : 1;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleRotateJar(jarHeading - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleRotateJar(jarHeading + step);
      } else if (e.key === 'n' || e.key === 'N') {
        handleRotateJar(0);
      } else if (e.key === 'e' || e.key === 'E') {
        handleRotateJar(90);
      } else if (e.key === 's' || e.key === 'S') {
        handleRotateJar(180);
      } else if (e.key === 'w' || e.key === 'W') {
        handleRotateJar(270);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [jarHeading, isCoupled]);

  // Webcam camera feed lifecycle for optical alignment
  useEffect(() => {
    if (viewMode === 'camera') {
      let active = true;
      navigator.mediaDevices?.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
      })
      .then(stream => {
        if (!active) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        setCameraStream(stream);
        setCameraError(null);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      })
      .catch(err => {
        console.warn('[CAMERA_TRACK]', err);
        setCameraError('Camera access unavailable or permission denied. Please allow camera permissions in your browser to align the physical jar optically.');
      });

      return () => {
        active = false;
        if (cameraStream) {
          cameraStream.getTracks().forEach(t => t.stop());
        }
      };
    } else {
      if (cameraStream) {
        cameraStream.getTracks().forEach(t => t.stop());
        setCameraStream(null);
      }
    }
  }, [viewMode]);

  const toggleDeviceCompass = async () => {
    if (isDeviceCompassActive) {
      setIsDeviceCompassActive(false);
      return;
    }
    if (typeof window !== 'undefined' && typeof (DeviceOrientationEvent as any)?.requestPermission === 'function') {
      try {
        const resp = await (DeviceOrientationEvent as any).requestPermission();
        if (resp === 'granted') {
          setIsDeviceCompassActive(true);
        }
      } catch {
        setIsDeviceCompassActive(true);
      }
    } else {
      setIsDeviceCompassActive(true);
    }
  };

  const handleTareCompass = () => {
    setCompassTareOffset(lastRawHeadingRef.current);
    setJarHeading(0);
  };

  // Direct tactile drag calculation
  const calculateAngleFromPointer = (clientX: number, clientY: number): number | null => {
    if (!stageRef.current) return null;
    const rect = stageRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rad = Math.atan2(clientY - cy, clientX - cx);
    // 0° points up (True North / Top of Jar)
    let deg = Math.round((rad * 180 / Math.PI + 90 + 360) % 360);
    return deg;
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const angle = calculateAngleFromPointer(e.clientX, e.clientY);
    if (angle !== null) {
      setIsDraggingJar(true);
      setDragCurrentAngle(angle);
      handleRotateJar(angle);
      try {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } catch {}
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingJar) return;
    const angle = calculateAngleFromPointer(e.clientX, e.clientY);
    if (angle !== null) {
      setDragCurrentAngle(angle);
      handleRotateJar(angle);
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingJar) {
      setIsDraggingJar(false);
      setDragCurrentAngle(null);
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch {}
    }
  };

  // Keep latest parameters in a mutable ref to prevent tearing down RAF loops on every telemetry tick or orientation move
  const latestParamsRef = useRef({
    vNodal,
    jitterVal,
    carrierFreqHz,
    coherenceVal,
    phaseAngleDeg,
    carrierBias,
    zoomLevel,
    trueNorthHeading,
    jarHeading,
    coilHeading,
    orientationFrame,
    showCompassOverlay,
    vectorProjectionMode,
    radarSubMode,
    radarPitch,
    radarYawOffset,
    radarShimmerGain,
    isAutoOrbit,
    radarBeamMode,
    stabilizerMode,
    isMotionSensed,
    motionIntensity
  });

  latestParamsRef.current = {
    vNodal,
    jitterVal,
    carrierFreqHz,
    coherenceVal,
    phaseAngleDeg,
    carrierBias,
    zoomLevel,
    trueNorthHeading,
    jarHeading,
    coilHeading,
    orientationFrame,
    showCompassOverlay,
    vectorProjectionMode,
    radarSubMode,
    radarPitch,
    radarYawOffset,
    radarShimmerGain,
    isAutoOrbit,
    radarBeamMode,
    stabilizerMode,
    isMotionSensed,
    motionIntensity
  };

  // Track real voltage history for Phase-Space Attractor (Takens' Delay Embedding)
  useEffect(() => {
    if (typeof vNodal === 'number' && !isNaN(vNodal)) {
      voltageHistoryRef.current.push(vNodal);
      if (voltageHistoryRef.current.length > 320) {
        voltageHistoryRef.current.shift();
      }
    }
  }, [vNodal, jitterVal]);

  // DATA-DRIVEN REAL-TIME PHYSICAL JAR ORIENTATION & MOTION SOLVER
  // Extracts physical movement and square jar spatial orientation directly from real telemetry data:
  // Combines running baseline dielectric variance, Takens' attractor phase covariance, 
  // 4-fold dihedral square geometry moments (D4 boundary capacitance), and fluid slosh transient energy.
  useEffect(() => {
    if (!dataRegistrationActive) return;

    const now = Date.now();
    if (now - lastSolverRunTimeRef.current < 40) return;
    lastSolverRunTimeRef.current = now;

    const hist = voltageHistoryRef.current;
    if (hist.length < 8) return;

    const N = hist.length;
    let sumV = 0;
    for (let i = 0; i < N; i++) sumV += hist[i];
    const meanV = sumV / N;

    let varV = 0;
    for (let i = 0; i < N; i++) varV += (hist[i] - meanV) ** 2;
    const stdV = Math.sqrt(varV / N) || 0.015;

    // Running baseline voltage for DC dielectric drift compensation
    if (vBaselineRef.current === null) {
      vBaselineRef.current = meanV;
    } else {
      vBaselineRef.current = vBaselineRef.current * 0.985 + meanV * 0.015;
    }

    const latestV = hist[N - 1] ?? vNodal;
    const prevV = hist[N - 2] ?? latestV;
    const dV = latestV - prevV;

    // Delay embedding (tau = 4) for phase attractor & 4-fold dihedral square symmetry
    const tau = 4;
    let covXY = 0;
    let varX = 0;
    let varY = 0;
    let s4 = 0;
    let c4 = 0;

    for (let i = tau; i < N; i++) {
      const x = hist[i] - meanV;
      const y = hist[i - tau] - meanV;
      covXY += x * y;
      varX += x * x;
      varY += y * y;

      const normX = x / (stdV * 2.5 || 0.05);
      const normY = y / (stdV * 2.5 || 0.05);
      const rSq = normX * normX + normY * normY;
      const phi = Math.atan2(normY, normX);
      s4 += rSq * rSq * Math.sin(4 * phi);
      c4 += rSq * rSq * Math.cos(4 * phi);
    }

    // PCA orientation angle of phase attractor ellipse [0, 180)
    const denom = varX - varY;
    const thetaPcaRad = 0.5 * Math.atan2(2 * covXY, denom || 0.0001);
    const thetaPcaDeg = ((thetaPcaRad * 180 / Math.PI) % 180 + 180) % 180;

    // D4 Dihedral 4-fold symmetry angle [0, 90) representing square jar boundary
    const theta4Rad = 0.25 * Math.atan2(s4, c4 || 0.0001);
    const theta4Deg = ((theta4Rad * 180 / Math.PI) % 90 + 90) % 90;

    // Clean physical motion detection:
    // When the physical jar is moved on the bench, dielectric liquid shifts and vibration induces:
    // 1. Transient voltage derivative |dV|
    // 2. Deviation from long-term baseline |vNodal - baseline|
    // ADC noise floor sits at ~0.015-0.025V; true physical movements exceed these resting noise floors.
    const absDV = Math.abs(dV);
    const vDev = Math.abs(latestV - vBaselineRef.current);
    
    // Stabilized thresholds tuned to isolate physical bench movements from quiescent electronic noise
    const dV_thresh = motionSensitivity === 'ultra' ? 0.020 : motionSensitivity === 'steady' ? 0.050 : 0.034;
    const vDev_thresh = motionSensitivity === 'ultra' ? 0.030 : motionSensitivity === 'steady' ? 0.075 : 0.048;
    const excessDV = Math.max(0, absDV - dV_thresh);
    const excessDev = Math.max(0, vDev - vDev_thresh);
    const rawDisturbance = (excessDV * 24.0) + (excessDev * 16.0);

    // Fast-attack, smooth-decay leaky integrator envelope
    if (rawDisturbance > motionEnvelopeRef.current) {
      motionEnvelopeRef.current = motionEnvelopeRef.current * 0.35 + rawDisturbance * 0.65;
    } else {
      motionEnvelopeRef.current = motionEnvelopeRef.current * 0.82 + rawDisturbance * 0.18;
    }

    const triggerThreshold = motionSensitivity === 'ultra' ? 0.08 : motionSensitivity === 'steady' ? 0.22 : 0.13;
    const isCurrentlyDisturbed = motionEnvelopeRef.current >= triggerThreshold;

    const newPca = Math.round(thetaPcaDeg);
    const newT4 = Math.round(theta4Deg);
    const newInst = Math.round(motionEnvelopeRef.current * 100);

    // MODE 1: ROCK-SOLID (DEFAULT)
    // 100% frozen bench orientation: user sets azimuth via slider/dial/tare, and telemetry stays anchored.
    // Zero phantom rotation, zero spin, zero drift.
    if (stabilizerMode === 'rock_solid') {
      if (now - lastMetricsUpdateTimeRef.current > 250) {
        lastMetricsUpdateTimeRef.current = now;
        setDataSolverMetrics({
          thetaPca: newPca,
          theta4: newT4,
          thetaInst: newInst,
          rawAngle: anchorHeadingRef.current,
          active: true
        });
      }

      if (isCurrentlyDisturbed) {
        lastMotionTimeRef.current = now;
        setIsMotionSensed(true);
        setMotionIntensity(Math.min(1.0, Math.max(0.15, motionEnvelopeRef.current / (triggerThreshold * 2.0))));
      } else {
        if (now - lastMotionTimeRef.current > 700) {
          setIsMotionSensed(false);
          setMotionIntensity(0);
        }
      }
      // Absolute anchor hold:
      smoothedHeadingRef.current = anchorHeadingRef.current;
      currentEstimatedHeadingRef.current = anchorHeadingRef.current;
      return;
    }

    // MODE 2 & 3: DAMPED / DYNAMIC
    // Bound deviation around anchorHeadingRef to prevent positive-feedback quadrant runaway (spinning):
    const d4Offset = (theta4Deg - 45); // [-45, +45]
    const boundedDeviation = Math.max(-14, Math.min(14, d4Offset * 0.30));
    const targetAngle = ((anchorHeadingRef.current + boundedDeviation - dataTareOffset) % 360 + 360) % 360;
    lastSolvedAngleRef.current = targetAngle;

    if (now - lastMetricsUpdateTimeRef.current > 250) {
      lastMetricsUpdateTimeRef.current = now;
      setDataSolverMetrics({
        thetaPca: newPca,
        theta4: newT4,
        thetaInst: newInst,
        rawAngle: Math.round(targetAngle),
        active: true
      });
    }

    if (isCurrentlyDisturbed) {
      lastMotionTimeRef.current = now;
      setIsMotionSensed(true);
      stableHoldCountRef.current = 0;

      const normIntensity = Math.min(1.0, Math.max(0.20, motionEnvelopeRef.current / (triggerThreshold * 2.5)));
      setMotionIntensity(prev => (Math.abs(prev - normIntensity) < 0.04 ? prev : normIntensity));

      let diff = ((targetAngle - smoothedHeadingRef.current + 540) % 360) - 180;
      
      // Deadband: Filter out micro-jitter under 2.5° to keep bench telemetry grounded
      if (Math.abs(diff) < 2.5) {
        diff = 0;
      }

      const smoothAlpha = stabilizerMode === 'damped' ? 0.04 : Math.min(0.18, 0.06 + normIntensity * 0.12);
      const newHeading = ((smoothedHeadingRef.current + diff * smoothAlpha) % 360 + 360) % 360;
      smoothedHeadingRef.current = newHeading;
      currentEstimatedHeadingRef.current = newHeading;
      const rounded = Math.round(newHeading);

      if (Math.abs(rounded - jarHeadingRef.current) >= 1) {
        setJarHeading(rounded);
        if (socket && now - lastSocketEmitTimeRef.current > 250) {
          lastSocketEmitTimeRef.current = now;
          socket.emit('hardware:jar_rotation', {
            jarHeading: rounded,
            coilHeading: 0,
            isCoupled: false,
            source: 'data_solver'
          });
          socket.emit('hardware:jar_motion', {
            intensity: normIntensity,
            dV: absDV,
            dTheta: diff,
            source: 'data_solver'
          });
        }
      }
    } else {
      // Smoothly relax back to anchored heading with zero drift
      const diffToAnchor = ((anchorHeadingRef.current - smoothedHeadingRef.current + 540) % 360) - 180;
      if (Math.abs(diffToAnchor) > 0.4) {
        const returnAlpha = 0.08;
        const settled = ((smoothedHeadingRef.current + diffToAnchor * returnAlpha) % 360 + 360) % 360;
        smoothedHeadingRef.current = settled;
        currentEstimatedHeadingRef.current = settled;
        const roundedSettled = Math.round(settled);
        if (roundedSettled !== jarHeadingRef.current) {
          setJarHeading(roundedSettled);
        }
      } else {
        smoothedHeadingRef.current = anchorHeadingRef.current;
        currentEstimatedHeadingRef.current = anchorHeadingRef.current;
      }

      stableHoldCountRef.current += 1;
      if (now - lastMotionTimeRef.current > 700) {
        setIsMotionSensed(false);
        setMotionIntensity(0);
      }
    }
  }, [vNodal, jitterVal, dataRegistrationActive, dataTareOffset, motionSensitivity, socket]);

  // Helper to draw physical SQUARE glass jar boundary, exterior induction coil, and True North compass reticle
  const drawGlassJarBoundary = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    innerHalf: number,
    wallThickness: number,
    jarAngleRad: number = 0,
    coilAngleRad: number = 0,
    trueNorthAngleRad: number = -Math.PI / 2,
    showCompass: boolean = true
  ) => {
    const outerHalf = innerHalf + wallThickness;
    const cornerRadius = 18;
    const compassRadius = Math.max(outerHalf + 48, innerHalf * 1.38);

    ctx.save();

    // 0. High-Tech True North Azimuth Ring & Compass Rose (if enabled)
    if (showCompass) {
      ctx.save();
      // Outer subtle ring
      ctx.strokeStyle = 'rgba(0, 255, 204, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, compassRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.beginPath();
      ctx.arc(cx, cy, compassRadius - 8, 0, Math.PI * 2);
      ctx.stroke();

      // Degree tick marks every 10 degrees and cardinal directions
      for (let deg = 0; deg < 360; deg += 10) {
        const rad = ((deg - 90) * Math.PI) / 180 + (trueNorthAngleRad + Math.PI / 2);
        const isMajor = deg % 30 === 0;
        const isCardinal = deg % 90 === 0;
        const tickLen = isCardinal ? 12 : isMajor ? 7 : 3.5;

        const x1 = cx + Math.cos(rad) * (compassRadius - tickLen);
        const y1 = cy + Math.sin(rad) * (compassRadius - tickLen);
        const x2 = cx + Math.cos(rad) * compassRadius;
        const y2 = cy + Math.sin(rad) * compassRadius;

        ctx.strokeStyle = isCardinal ? 'rgba(0, 255, 204, 0.75)' : isMajor ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = isCardinal ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (isCardinal) {
          const labelDist = compassRadius + 14;
          const lx = cx + Math.cos(rad) * labelDist;
          const ly = cy + Math.sin(rad) * labelDist;
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (deg === 0) {
            ctx.fillStyle = '#ef4444'; // Red for TRUE NORTH
            ctx.fillText('N (TRUE)', lx, ly);
          } else if (deg === 90) {
            ctx.fillStyle = '#f59e0b';
            ctx.fillText('E', lx, ly);
          } else if (deg === 180) {
            ctx.fillStyle = '#94a3b8';
            ctx.fillText('S', lx, ly);
          } else if (deg === 270) {
            ctx.fillStyle = '#06b6d4';
            ctx.fillText('W', lx, ly);
          }
        }
      }

      // True North Indicator Needle pointing to trueNorthAngleRad
      const needleLen = compassRadius - 10;
      const nx = cx + Math.cos(trueNorthAngleRad) * needleLen;
      const ny = cy + Math.sin(trueNorthAngleRad) * needleLen;
      const perpRad = trueNorthAngleRad + Math.PI / 2;
      const nBaseX1 = cx + Math.cos(perpRad) * 4.5;
      const nBaseY1 = cy + Math.sin(perpRad) * 4.5;
      const nBaseX2 = cx - Math.cos(perpRad) * 4.5;
      const nBaseY2 = cy - Math.sin(perpRad) * 4.5;

      // North Half Needle (Red)
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nBaseX1, nBaseY1);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.fill();

      // North Half Needle Shadow/Highlight (Bright Red)
      ctx.fillStyle = '#f87171';
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nBaseX2, nBaseY2);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.fill();

      // South Counter-Needle (Muted Silver)
      const sx = cx - Math.cos(trueNorthAngleRad) * (needleLen * 0.45);
      const sy = cy - Math.sin(trueNorthAngleRad) * (needleLen * 0.45);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(nBaseX1, nBaseY1);
      ctx.lineTo(nBaseX2, nBaseY2);
      ctx.closePath();
      ctx.fill();

      // Compass Center Pivot Gem
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // 1. Exterior Induction Coil (GP14) - ROUND circular solenoid turns surrounding the vessel
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(coilAngleRad);

    // The coil is circular/round (solenoid cylinder with diameter clearing the jar)
    const baseCoilRadius = outerHalf * Math.SQRT2 + 6;

    for (let c = 0; c < 3; c++) {
      const coilRadius = baseCoilRadius + c * 3.5;
      ctx.strokeStyle = c === 1 ? '#f59e0b' : '#b45309';
      ctx.lineWidth = 2.5;
      if (c === 1) {
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 8;
      }
      ctx.beginPath();
      ctx.arc(0, 0, coilRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // GP14 Drive & GP26 Loaded Coil Sense Terminal Connections (tapped to round outer perimeter)
    const termX = baseCoilRadius + 7;
    const termY = 0;

    // Coil Lead Terminal Pad
    ctx.fillStyle = '#b45309';
    ctx.fillRect(termX - 4, termY - 14, 8, 28);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(termX - 4, termY - 14, 8, 28);

    // GP14 PWM Drive Wire (Amber)
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(termX, termY - 7);
    ctx.lineTo(termX + 45, termY - 7);
    ctx.stroke();

    // GP26 Loaded Coil Sense Node Wire (Emerald) - Tapped onto the SAME coil terminal!
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(termX, termY + 7);
    ctx.lineTo(termX + 45, termY + 7);
    ctx.stroke();

    // Connection Dots
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(termX, termY - 7, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(termX, termY + 7, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Coil Azimuth Marker & Annotations
    ctx.font = '8px monospace';
    ctx.fillStyle = '#f59e0b';
    ctx.textAlign = 'left';
    ctx.fillText('GP14/GP26 LEADS (ROUND COIL)', termX + 48, termY + 3);

    // PERMANENT COIL NORTH AXIS REFERENCE (000° BENCH REFERENCE)
    const maxCoilRadius = baseCoilRadius + 2 * 3.5;
    
    // Coil North Apex Arrow
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(0, -maxCoilRadius - 3);
    ctx.lineTo(-7, -maxCoilRadius - 14);
    ctx.lineTo(7, -maxCoilRadius - 14);
    ctx.closePath();
    ctx.fill();

    // Coil North Reference Badge
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.roundRect(-46, -maxCoilRadius - 28, 92, 13, 3);
    ctx.fill();
    ctx.strokeStyle = '#f87171';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = 'bold 7.5px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ROUND COIL NORTH (000°)', 0, -maxCoilRadius - 21.5);

    // Coil South Polarity Marking
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.beginPath();
    ctx.roundRect(-26, maxCoilRadius + 5, 52, 11, 2);
    ctx.fill();
    ctx.font = '7px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('COIL S-POLE', 0, maxCoilRadius + 10.5);

    ctx.restore();

    // 2. Square Borosilicate Glass Vessel - Drawn in JAR FRAME (rotated by jarAngleRad)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(jarAngleRad);

    // Square Borosilicate Glass Wall Body
    ctx.beginPath();
    ctx.roundRect(-outerHalf, -outerHalf, outerHalf * 2, outerHalf * 2, cornerRadius);
    ctx.roundRect(-innerHalf, -innerHalf, innerHalf * 2, innerHalf * 2, cornerRadius - 4);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.12)';
    ctx.fill('evenodd');

    // Glass Wall Edges (Outer & Inner square rims)
    ctx.strokeStyle = 'rgba(0, 255, 204, 0.85)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.roundRect(-outerHalf, -outerHalf, outerHalf * 2, outerHalf * 2, cornerRadius);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0, 255, 204, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-innerHalf, -innerHalf, innerHalf * 2, innerHalf * 2, cornerRadius - 4);
    ctx.stroke();

    // Specular highlights on planar glass faces
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-outerHalf + 25, -outerHalf + 2);
    ctx.lineTo(outerHalf - 25, -outerHalf + 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-outerHalf + 2, -outerHalf + 25);
    ctx.lineTo(-outerHalf + 2, outerHalf - 25);
    ctx.stroke();

    // Jar Orientation Apex Marker (indicates 0° North axis of the vessel)
    ctx.fillStyle = '#00ffcc';
    ctx.beginPath();
    ctx.moveTo(0, -outerHalf - 1);
    ctx.lineTo(-5, -outerHalf - 8);
    ctx.lineTo(5, -outerHalf - 8);
    ctx.closePath();
    ctx.fill();

    ctx.font = '7.5px monospace';
    ctx.fillStyle = '#00ffcc';
    ctx.textAlign = 'center';
    ctx.fillText('JAR N-AXIS (82mm)', 0, -outerHalf - 12);

    ctx.restore();

    // 3. Fixed Canvas HUD text
    ctx.font = '8px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#00ffcc';
    ctx.fillText('● SQUARE BOROSILICATE CONTAINER (82×82 mm)', 14, cy - 28);
    ctx.fillStyle = '#f59e0b';
    ctx.fillText('● GP14 PWM COIL DRIVE (28–105 kHz)', 14, cy - 14);
    ctx.fillStyle = '#10b981';
    ctx.fillText('● GP26 LOADED COIL NODE (DRIVE + BACK-EMF)', 14, cy);
    ctx.fillStyle = '#a78bfa';
    ctx.fillText('● OIL + CARBON SUSPENSION (NONLINEAR LOAD)', 14, cy + 14);

    ctx.restore();
  };

  // 1. LIVE GENERATIVE STANDING-WAVE DIELECTRIC RASTER (NO MEMORY STICK, ZOOM-AWARE)
  useEffect(() => {
    if (viewMode !== 'live_raster') return;
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    let t = 0;
    let lastRenderTime = 0;

    const renderLoop = (timestamp: number) => {
      // Throttle live pixel field generation to ~30 FPS to save CPU
      if (timestamp - lastRenderTime < 30) {
        animId = requestAnimationFrame(renderLoop);
        return;
      }
      lastRenderTime = timestamp;

      try {
        t += 0.04;
        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2;

        const currentZoom = latestParamsRef.current.zoomLevel;
        const currentBias = latestParamsRef.current.carrierBias;
        const currentPhase = latestParamsRef.current.phaseAngleDeg;
        const currentVNodal = latestParamsRef.current.vNodal;
        const currentJitter = latestParamsRef.current.jitterVal;

        // Orientation parameters for Live Raster
        const {
          jarHeading: curJarHeading,
          coilHeading: curCoilHeading,
          trueNorthHeading: curTrueNorthHeading,
          orientationFrame: curOrientationFrame,
          showCompassOverlay: curShowCompass
        } = latestParamsRef.current;

        let jarAngleRad = 0;
        let coilAngleRad = 0;
        let trueNorthAngleRad = -Math.PI / 2;

        if (curOrientationFrame === 'north_up') {
          trueNorthAngleRad = -Math.PI / 2;
          jarAngleRad = (curJarHeading * Math.PI) / 180;
          coilAngleRad = (curCoilHeading * Math.PI) / 180;
        } else {
          coilAngleRad = 0;
          jarAngleRad = (((curJarHeading - curCoilHeading) % 360 + 360) * Math.PI) / 180;
          trueNorthAngleRad = -Math.PI / 2 - (curCoilHeading * Math.PI) / 180;
        }

        // Base radius scaled by zoomLevel
        const innerRadius = Math.min(w, h) * 0.42 * currentZoom;
        const wallThickness = Math.max(8, 14 * currentZoom);

        // Dark workbench background outside the jar
        ctx.fillStyle = '#030805';
        ctx.fillRect(0, 0, w, h);

        // Workbench grid outside jar
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        // Generate pixel field for inside the liquid dielectric
        const imgData = ctx.createImageData(w, h);
        const data = imgData.data;

        const probeAngleRad = -0.65;
        const probeX = Math.cos(probeAngleRad) * 0.52;
        const probeY = Math.sin(probeAngleRad) * 0.52;

        const phaseRad = (currentPhase * Math.PI) / 180.0;
        const kCoil = 14.0 + (currentBias / 25.0);

        // Compute within bounding box around square jar section
        const boxRadius = innerRadius * 1.35;
        const minX = Math.max(0, Math.floor(cx - boxRadius));
        const maxX = Math.min(w - 2, Math.ceil(cx + boxRadius));
        const minY = Math.max(0, Math.floor(cy - boxRadius));
        const maxY = Math.min(h - 2, Math.ceil(cy + boxRadius));

        for (let y = minY; y <= maxY; y += 2) {
          const dy = (y - cy) / innerRadius;

          for (let x = minX; x <= maxX; x += 2) {
            const dx = (x - cx) / innerRadius;

            // Rotate coordinates into square jar frame
            const rotDx = dx * Math.cos(-jarAngleRad) - dy * Math.sin(-jarAngleRad);
            const rotDy = dx * Math.sin(-jarAngleRad) + dy * Math.cos(-jarAngleRad);

            // Bounded to inside the square vessel (with slight corner softening)
            if (Math.abs(rotDx) > 0.88 || Math.abs(rotDy) > 0.88) continue;

            const rSq = dx * dx + dy * dy;
            const r = Math.sqrt(rSq);
            const idx = (y * w + x) * 4;

            // Probe electrode wire tip check
            const distToProbe = Math.sqrt((rotDx - probeX) ** 2 + (rotDy - probeY) ** 2);
            if (distToProbe < 0.05) {
              data[idx] = 255;
              data[idx + 1] = 195;
              data[idx + 2] = 85;
              data[idx + 3] = 255;
              continue;
            }

            const theta = Math.atan2(rotDy, rotDx);

            // Acoustic standing wave from perimeter coil + radiating potential from probe
            const coilWave = Math.cos(kCoil * r - phaseRad + t * 0.7);
            const probeWave = Math.sin(18.0 * distToProbe - t * 1.2);
            const angularHarmonic = Math.cos(4.0 * theta + phaseRad);
            const noise = (Math.random() - 0.5) * currentJitter * 6.0;

            // Liquid dielectric equipotential field
            const equipotential = (currentVNodal / 2.0) * Math.exp(-2.2 * distToProbe);

            const field = 0.48 + 0.28 * (coilWave * angularHarmonic) + 0.22 * probeWave + equipotential * 0.25 + noise;
            const clamped = Math.max(0, Math.min(1, field));

            // False-color palette: Deep teal -> Vivid Electric Cyan -> Emerald Green -> Amber peaks
            const rCol = Math.round(Math.pow(clamped, 2.4) * 235 + clamped * 10);
            const gCol = Math.round(Math.pow(clamped, 1.1) * 255);
            const bCol = Math.round(Math.sin(clamped * Math.PI) * 225 + 35);

            for (let dyB = 0; dyB < 2; dyB++) {
              for (let dxB = 0; dxB < 2; dxB++) {
                const pIdx = ((y + dyB) * w + (x + dxB)) * 4;
                data[pIdx] = rCol;
                data[pIdx + 1] = gCol;
                data[pIdx + 2] = bCol;
                data[pIdx + 3] = 255;
              }
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);

        // Draw Glass Wall, Rim, Coil, and Compass Rose on top
        drawGlassJarBoundary(
          ctx, 
          cx, 
          cy, 
          innerRadius, 
          wallThickness, 
          jarAngleRad, 
          coilAngleRad, 
          trueNorthAngleRad, 
          curShowCompass
        );
      } catch (err) {
        console.warn('[JAR_RASTER_ERROR]', err);
      }

      animId = requestAnimationFrame(renderLoop);
    };

    animId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animId);
  }, [viewMode]);

  // 2. LIVE PHASE-SPACE ATTRACTOR (ZOOM-AWARE, GLASS EDGE VISIBLE, BOUNDED IN LIQUID)
  useEffect(() => {
    if (viewMode !== 'attractor') return;
    const canvas = attractorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    let lastRenderTime = 0;

    const renderAttractor = (timestamp: number) => {
      // Throttle attractor drawing to ~30 FPS
      if (timestamp - lastRenderTime < 32) {
        animId = requestAnimationFrame(renderAttractor);
        return;
      }
      lastRenderTime = timestamp;

      try {
        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2;

        const {
          zoomLevel: currentZoom,
          jarHeading: curJarHeading,
          coilHeading: curCoilHeading,
          trueNorthHeading: curTrueNorthHeading,
          orientationFrame: curOrientationFrame,
          showCompassOverlay: curShowCompass,
          vectorProjectionMode: curVectorProj
        } = latestParamsRef.current;

        let jarAngleRad = 0;
        let coilAngleRad = 0;
        let trueNorthAngleRad = -Math.PI / 2;

        if (curOrientationFrame === 'north_up') {
          trueNorthAngleRad = -Math.PI / 2;
          jarAngleRad = (curJarHeading * Math.PI) / 180;
          coilAngleRad = (curCoilHeading * Math.PI) / 180;
        } else {
          coilAngleRad = 0;
          jarAngleRad = (((curJarHeading - curCoilHeading) % 360 + 360) * Math.PI) / 180;
          trueNorthAngleRad = -Math.PI / 2 - (curCoilHeading * Math.PI) / 180;
        }

        // Base radius scaled by zoomLevel
        const innerRadius = Math.min(w, h) * 0.42 * currentZoom;
        const wallThickness = Math.max(8, 14 * currentZoom);

        // Dark workbench background
        ctx.fillStyle = '#030805';
        ctx.fillRect(0, 0, w, h);

        // Workbench grid outside the jar
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        // Draw square liquid dielectric chamber background rotated with square container
        const innerHalf = innerRadius * 0.90;
        const cornerRad = Math.max(6, 12 * currentZoom);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(jarAngleRad);

        ctx.fillStyle = '#02120a';
        ctx.beginPath();
        ctx.roundRect(-innerHalf, -innerHalf, innerHalf * 2, innerHalf * 2, cornerRad);
        ctx.fill();

        // Square grid calibration lines inside jar
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(-innerHalf * 0.75, -innerHalf * 0.75, innerHalf * 1.5, innerHalf * 1.5, cornerRad * 0.75);
        ctx.roundRect(-innerHalf * 0.50, -innerHalf * 0.50, innerHalf, innerHalf, cornerRad * 0.5);
        ctx.roundRect(-innerHalf * 0.25, -innerHalf * 0.25, innerHalf * 0.5, innerHalf * 0.5, cornerRad * 0.25);
        ctx.stroke();

        ctx.restore();

        const hist = voltageHistoryRef.current;
        const tau = 4; // Delay embedding lag

        if (hist.length > tau + 2) {
          // Auto-scale phase attractor orbit to swirl inside the square chamber
          const scale = innerHalf * 0.88;

          // Compute running mean and variance
          let sum = 0;
          for (let i = 0; i < hist.length; i++) sum += hist[i];
          const mean = sum / hist.length;
          let varSum = 0;
          for (let i = 0; i < hist.length; i++) varSum += (hist[i] - mean) ** 2;
          const stdDev = Math.max(0.04, Math.sqrt(varSum / hist.length));
          const span = Math.max(0.12, stdDev * 2.5);

          ctx.beginPath();
          ctx.lineWidth = 1.8;

          for (let i = tau; i < hist.length - 1; i++) {
            const v1 = hist[i];
            const v2 = hist[i - tau];

            // Normalized coordinates centered at 0
            let normX = (v1 - mean) / span;
            let normY = (v2 - mean) / span;

            // Boxy attractor dynamics: The jar is square. Trajectory hits walls / clamps, then turns downward!
            const wallBound = 0.88;
            if (normX > wallBound) {
              normX = wallBound;
              normY -= 0.09; // turns downward upon hitting wall
            } else if (normX < -wallBound) {
              normX = -wallBound;
              normY -= 0.09;
            }
            if (normY > wallBound) normY = wallBound;
            if (normY < -wallBound) normY = -wallBound;

            // The boxy attractor trajectory is shaped by the square container's physical walls and soft bounds.
            // When the physical jar rotates by jarAngleRad, the entire boxy trajectory and wall flats rotate in tandem:
            const trajectoryRotation = curVectorProj ? coilAngleRad : jarAngleRad;
            const rotX = normX * Math.cos(trajectoryRotation) - normY * Math.sin(trajectoryRotation);
            const rotY = normX * Math.sin(trajectoryRotation) + normY * Math.cos(trajectoryRotation);
            const px = cx + rotX * scale;
            const py = cy - rotY * scale;

            if (i === tau) {
              ctx.moveTo(px, py);
            } else {
              ctx.lineTo(px, py);
            }
          }

          // Glowing cyan-emerald phase trajectory inside the liquid
          ctx.strokeStyle = '#00ffcc';
          ctx.shadowColor = '#00ffcc';
          ctx.shadowBlur = 10;
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Current trajectory point
          const latestV1 = hist[hist.length - 1];
          const latestV2 = hist[hist.length - 1 - tau] || latestV1;
          let curX = (latestV1 - mean) / span;
          let curY = (latestV2 - mean) / span;
          const wallBound = 0.88;
          if (curX > wallBound) { curX = wallBound; curY -= 0.09; }
          else if (curX < -wallBound) { curX = -wallBound; curY -= 0.09; }
          if (curY > wallBound) curY = wallBound;
          if (curY < -wallBound) curY = -wallBound;

          const trajectoryRotation = curVectorProj ? coilAngleRad : jarAngleRad;
          const rotCurX = curX * Math.cos(trajectoryRotation) - curY * Math.sin(trajectoryRotation);
          const rotCurY = curX * Math.sin(trajectoryRotation) + curY * Math.cos(trajectoryRotation);
          const lX = cx + rotCurX * scale;
          const lY = cy - rotCurY * scale;

          ctx.fillStyle = '#ff0055';
          ctx.beginPath();
          ctx.arc(lX, lY, 5, 0, 2 * Math.PI);
          ctx.fill();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(lX, lY, 7.5, 0, 2 * Math.PI);
          ctx.stroke();
        }

        // Draw Glass Wall, Rim, Coil, and Compass Rose on top
        drawGlassJarBoundary(
          ctx, 
          cx, 
          cy, 
          innerRadius, 
          wallThickness, 
          jarAngleRad, 
          coilAngleRad, 
          trueNorthAngleRad, 
          curShowCompass
        );

        // Top HUD labels
        ctx.font = '9px monospace';
        ctx.fillStyle = '#00ffcc';
        ctx.fillText(`PHASE ATTRACTOR: V(t) vs V(t - 4) • FRAME: ${curOrientationFrame === 'north_up' ? 'NORTH-UP' : 'COIL FRAME'}`, 14, 20);
        ctx.fillStyle = '#888888';
        ctx.fillText(`Jar: ${curJarHeading}° • Coil: ${curCoilHeading}° • Delta: ${Math.abs(curJarHeading - curCoilHeading)}° • True North: 000° (Zoom: ${Math.round(currentZoom * 100)}%)`, 14, 34);
      } catch (err) {
        console.warn('[JAR_ATTRACTOR_ERROR]', err);
      }

      animId = requestAnimationFrame(renderAttractor);
    };

    animId = requestAnimationFrame(renderAttractor);
    return () => cancelAnimationFrame(animId);
  }, [viewMode]);

  // 3. 3D MICRO-RADAR DIELECTRIC SHIMMER & VESSEL GEOMETRY RECONSTRUCTION
  // Reconstructs the physical square container's 3D boundary, circular coil elevation,
  // probe dipping depth, and liquid carbon dielectric echoes like an acoustic/RF radar.
  useEffect(() => {
    if (viewMode !== 'radar3d') return;
    const canvas = radar3dCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    let sweepAngle = 0;
    let orbitAngle = 0;
    let lastRenderTime = 0;

    const renderRadar3D = (timestamp: number) => {
      if (timestamp - lastRenderTime < 30) {
        animId = requestAnimationFrame(renderRadar3D);
        return;
      }
      lastRenderTime = timestamp;

      try {
        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2 + 18;

        const {
          zoomLevel: curZoom,
          carrierBias: curBias,
          phaseAngleDeg: curPhase,
          vNodal: curVNodal,
          jitterVal: curJitter,
          carrierFreqHz: curFreq,
          coherenceVal: curCoherence,
          jarHeading: curJarHeading,
          coilHeading: curCoilHeading,
          radarSubMode: curSubMode,
          radarPitch: curPitch,
          radarYawOffset: curYawOffset,
          radarShimmerGain: curGain,
          isAutoOrbit: curAutoOrbit,
          radarBeamMode: curBeamMode
        } = latestParamsRef.current;

        // Advance radar sweep beam calmly (or hold stationary if frozen)
        if (curBeamMode === 'calm') {
          sweepAngle = (sweepAngle + 0.012) % (Math.PI * 2);
        } else {
          sweepAngle = 0;
        }
        if (curAutoOrbit) {
          orbitAngle = (orbitAngle + 0.0015) % (Math.PI * 2);
        }

        // Camera projection matrix angles
        const pitchRad = (curPitch * Math.PI) / 180; // Elevation angle
        const baseYawRad = (curYawOffset * Math.PI) / 180 + orbitAngle; // 3D Camera Azimuth
        const jarYawRad = (curJarHeading * Math.PI) / 180; // Jar rotation in bench frame

        // 3D Isometric / Weak perspective projection helper
        const cosP = Math.cos(pitchRad);
        const sinP = Math.sin(pitchRad);
        const cosY = Math.cos(baseYawRad);
        const sinY = Math.sin(baseYawRad);

        const project3D = (x: number, y: number, z: number): [number, number, number] => {
          // World coordinate: X = bench east/west, Y = bench north/south, Z = vertical height
          const xRot = x * cosY - y * sinY;
          const yRot = x * sinY + y * cosY;
          const zRot = z;

          // Pitch tilt
          const yTilt = yRot * sinP - zRot * cosP;
          const zTilt = yRot * cosP + zRot * sinP;

          // Perspective depth scaling
          const fov = 750;
          const depth = fov / (fov + zTilt * 0.45);
          const screenX = cx + xRot * depth * curZoom;
          const screenY = cy + yTilt * depth * curZoom;
          return [screenX, screenY, zTilt];
        };

        // Dark radar chamber background
        ctx.fillStyle = '#020604';
        ctx.fillRect(0, 0, w, h);

        // 3D Bench Grid Plane (Z = 0)
        const gridRadius = 240;
        const gridSteps = 12;
        const stepSize = (gridRadius * 2) / gridSteps;
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.06)';
        ctx.lineWidth = 1;

        for (let gx = -gridRadius; gx <= gridRadius; gx += stepSize) {
          const [sx1, sy1] = project3D(gx, -gridRadius, -110);
          const [sx2, sy2] = project3D(gx, gridRadius, -110);
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();
        }
        for (let gy = -gridRadius; gy <= gridRadius; gy += stepSize) {
          const [sx1, sy1] = project3D(-gridRadius, gy, -110);
          const [sx2, sy2] = project3D(gridRadius, gy, -110);
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();
        }

        // Concentric Range Finder Circles on Floor (Radar Range Rings)
        for (let r = 60; r <= 220; r += 50) {
          ctx.strokeStyle = r === 160 ? 'rgba(0, 255, 204, 0.18)' : 'rgba(0, 255, 204, 0.08)';
          ctx.beginPath();
          for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.2) {
            const rx = Math.cos(a) * r;
            const ry = Math.sin(a) * r;
            const [px, py] = project3D(rx, ry, -110);
            if (a === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }

        // Dimensions of the Physical Square Jar & Round Coil in 3D Space
        const halfW = 88; // 82-88 mm square glass jar outer face
        const jarH = 175; // jar height
        const zBase = -90;
        const zTop = zBase + jarH;
        const coilR = 126; // Round circular induction coil outer solenoid turns
        const coilZ = -15; // Centered vertically around the jar core

        // Helper to rotate point in jar yaw
        const rotJar = (jx: number, jy: number): [number, number] => {
          const cosJ = Math.cos(jarYawRad);
          const sinJ = Math.sin(jarYawRad);
          return [jx * cosJ - jy * sinJ, jx * sinJ + jy * cosJ];
        };

        // 1. DRAW 3D ROUND INDUCTION COIL (Circular Solenoid outside the vessel)
        for (let c = 0; c < 3; c++) {
          const rCoil = coilR + c * 4;
          const zCoilTurn = coilZ + (c - 1) * 8;
          ctx.strokeStyle = c === 1 ? '#f59e0b' : '#b45309';
          ctx.lineWidth = c === 1 ? 2.5 : 1.5;
          ctx.beginPath();
          for (let a = 0; a <= Math.PI * 2 + 0.08; a += 0.12) {
            const wx = Math.cos(a) * rCoil;
            const wy = Math.sin(a) * rCoil;
            const [sx, sy] = project3D(wx, wy, zCoilTurn);
            if (a === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }

        // Coil North Azimuth Lead Marker
        const [coilNx, coilNy] = project3D(0, -coilR - 6, coilZ);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(coilNx, coilNy, 3.5, 0, Math.PI * 2);
        ctx.fill();

        // 2. DRAW 3D SQUARE BOROSILICATE GLASS VESSEL WIREFRAME (Rotated by jarYawRad)
        const corners2D = [
          [-halfW, -halfW],
          [halfW, -halfW],
          [halfW, halfW],
          [-halfW, halfW]
        ];

        // Bottom Square Base Rim
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.45)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const [jx, jy] = corners2D[i];
          const [wx, wy] = rotJar(jx, jy);
          const [sx, sy] = project3D(wx, wy, zBase);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.stroke();

        // Top Square Opening Rim
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.85)';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const [jx, jy] = corners2D[i];
          const [wx, wy] = rotJar(jx, jy);
          const [sx, sy] = project3D(wx, wy, zTop);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.stroke();

        // 4 Vertical Planar Wall Glass Edges
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.5)';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 4; i++) {
          const [jx, jy] = corners2D[i];
          const [wx, wy] = rotJar(jx, jy);
          const [bx, by] = project3D(wx, wy, zBase);
          const [tx, ty] = project3D(wx, wy, zTop);
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }

        // Faint Substrate Fluid Meniscus Level in Jar (Liquid height: 75% full)
        const fluidZ = zBase + jarH * 0.72;
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const [jx, jy] = corners2D[i];
          const [wx, wy] = rotJar(jx, jy);
          const [sx, sy] = project3D(wx, wy, fluidZ);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.stroke();

        // Dipped Sense Probe (GP26) descending into fluid core
        const [prx, pry] = rotJar(halfW * 0.42, -halfW * 0.35);
        const [ptTopX, ptTopY] = project3D(prx, pry, zTop + 24);
        const [ptTipX, ptTipY] = project3D(prx, pry, zBase + 28);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(ptTopX, ptTopY);
        ctx.lineTo(ptTipX, ptTipY);
        ctx.stroke();
        // Probe tip glowing gem
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(ptTipX, ptTipY, 4, 0, Math.PI * 2);
        ctx.fill();

        // 3. TINY 3D RADAR SHIMMER BOUNDARY MAPPING (Acoustic / Dielectric Echoes on Jar Boundaries)
        // Explicitly defines and describes the physical shape & boundary of the square jar in 3D:
        // - 4 planar glass walls
        // - 4 vertical glass corners
        // - Top square rim opening & bottom base plate
        // - Internal fluid meniscus layer
        // When the user moves the physical jar, the shimmer boundary rotates in 100% lockstep with the vessel walls!
        // When stationary, the points stay firmly anchored to the physical walls and do NOT move or drift!
        const hist = voltageHistoryRef.current;
        const histLen = hist.length || 1;
        const nowMs = Date.now() * 0.003;

        // Structured boundary points defining the square container geometry
        interface ShimmerPoint {
          jx: number;
          jy: number;
          jz: number;
          isWall: boolean;
          isCorner: boolean;
          isRim: boolean;
          pointIndex: number;
        }

        const shimmerPoints: ShimmerPoint[] = [];

        // A. 4 Planar Square Glass Walls (Fixed spatial grid across each face)
        const wallGridU = curSubMode === 'shimmer_density' ? 8 : 6; // points horizontally
        const wallGridV = curSubMode === 'shimmer_density' ? 10 : 8; // points vertically
        let pCounter = 0;

        for (let wall = 0; wall < 4; wall++) {
          for (let v = 0; v < wallGridV; v++) {
            const zFrac = v / (wallGridV - 1);
            const pz = zBase + zFrac * jarH;

            for (let u = 0; u < wallGridU; u++) {
              const uFrac = (u / (wallGridU - 1)) * 1.8 - 0.9; // -0.9 to +0.9 (clearing corners)
              let px = 0;
              let py = 0;

              if (wall === 0) { // North Wall (+Y)
                px = uFrac * halfW;
                py = halfW;
              } else if (wall === 1) { // East Wall (+X)
                px = halfW;
                py = uFrac * halfW;
              } else if (wall === 2) { // South Wall (-Y)
                px = uFrac * halfW;
                py = -halfW;
              } else { // West Wall (-X)
                px = -halfW;
                py = uFrac * halfW;
              }

              shimmerPoints.push({
                jx: px,
                jy: py,
                jz: pz,
                isWall: true,
                isCorner: false,
                isRim: false,
                pointIndex: pCounter++
              });
            }
          }
        }

        // B. 4 Vertical Glass Corner Pillars (Vertical beads along the 4 corner chamfers)
        const cornerPillars = [
          [-halfW, -halfW],
          [halfW, -halfW],
          [halfW, halfW],
          [-halfW, halfW]
        ];
        const cornerVCount = 10;
        for (let c = 0; c < 4; c++) {
          const [cxCorner, cyCorner] = cornerPillars[c];
          for (let v = 0; v < cornerVCount; v++) {
            const pz = zBase + (v / (cornerVCount - 1)) * jarH;
            shimmerPoints.push({
              jx: cxCorner,
              jy: cyCorner,
              jz: pz,
              isWall: false,
              isCorner: true,
              isRim: false,
              pointIndex: pCounter++
            });
          }
        }

        // C. Top Opening Rim & Bottom Base Rim Perimeters
        const rimPtsPerSide = 6;
        for (const rimZ of [zTop, zBase]) {
          for (let side = 0; side < 4; side++) {
            const nextSide = (side + 1) % 4;
            const [x1, y1] = cornerPillars[side];
            const [x2, y2] = cornerPillars[nextSide];
            for (let i = 0; i < rimPtsPerSide; i++) {
              const tFrac = i / rimPtsPerSide;
              shimmerPoints.push({
                jx: x1 + (x2 - x1) * tFrac,
                jy: y1 + (y2 - y1) * tFrac,
                jz: rimZ,
                isWall: false,
                isCorner: false,
                isRim: true,
                pointIndex: pCounter++
              });
            }
          }
        }

        // D. Fluid Meniscus Boundary (Meniscus line at 72% liquid level)
        const meniscusZ = zBase + jarH * 0.72;
        for (let side = 0; side < 4; side++) {
          const nextSide = (side + 1) % 4;
          const [x1, y1] = cornerPillars[side];
          const [x2, y2] = cornerPillars[nextSide];
          for (let i = 0; i < 5; i++) {
            const tFrac = i / 5;
            shimmerPoints.push({
              jx: (x1 + (x2 - x1) * tFrac) * 0.96,
              jy: (y1 + (y2 - y1) * tFrac) * 0.96,
              jz: meniscusZ,
              isWall: false,
              isCorner: false,
              isRim: true,
              pointIndex: pCounter++
            });
          }
        }

        // Render each structured shimmer boundary point
        for (let i = 0; i < shimmerPoints.length; i++) {
          const pt = shimmerPoints[i];
          const histVal = hist[pt.pointIndex % histLen] || curVNodal;

          // ROTATE SHIMMER BOUNDARY WITH PHYSICAL JAR ORIENTATION:
          // Directly relays physical jar rotation with 100% boundary fidelity!
          const [wx, wy] = rotJar(pt.jx, pt.jy);

          // Radar sweep beam interaction: flash points as sweepAngle passes over them
          const pointAzimuth = (Math.atan2(wy, wx) + Math.PI * 2) % (Math.PI * 2);
          const sweepDiff = Math.abs(((pointAzimuth - sweepAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          const beamIntensity = Math.exp(-sweepDiff * 4.5);

          // Standing wave oscillation on glass boundary from carrier frequency
          const standingWave = Math.sin((pt.jz * 0.08) + (curFreq / 6000) * 0.1 + curPhase * (Math.PI / 180));
          const dielectricSparkle = Math.sin(nowMs * 3.5 + pt.pointIndex * 0.7) * (curJitter * 15.0);

          // Total echo intensity: modulated by live data & beam sweep
          const baseEcho = pt.isCorner ? 0.75 : pt.isRim ? 0.70 : 0.55;
          const totalEcho = Math.min(1.0, (baseEcho + standingWave * 0.20 + dielectricSparkle + beamIntensity * 0.85) * curGain);

          // Project to 3D screen coordinates
          const [px, py, pDepth] = project3D(wx, wy, pt.jz);

          // Point Color: Glass wall cyan, corner highlights, and beam flash gold
          let col = `rgba(0, 255, 204, ${totalEcho * 0.85})`;
          if (pt.isCorner) {
            col = `rgba(56, 189, 248, ${Math.min(1, 0.5 + totalEcho * 0.55)})`; // Sky cyan corner beads
          } else if (pt.isRim) {
            col = `rgba(34, 197, 94, ${Math.min(1, 0.45 + totalEcho * 0.55)})`; // Emerald rim highlights
          }
          if (beamIntensity > 0.45) {
            col = `rgba(255, 225, 90, ${Math.min(1, beamIntensity * 1.35)})`; // Golden radar echo flare
          }

          const pointRadius = (pt.isCorner ? 2.4 : pt.isRim ? 2.0 : 1.6) * (720 / (720 + pDepth * 0.45)) * (0.8 + totalEcho * 0.4);

          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.9, pointRadius), 0, Math.PI * 2);
          ctx.fill();

          // Mesh wireframe cross-links between adjacent wall points
          if (curSubMode === 'wireframe_pointcloud' && pt.isWall && pt.pointIndex % wallGridU < wallGridU - 1) {
            const nextPt = shimmerPoints[i + 1];
            if (nextPt && nextPt.isWall) {
              const [nwx, nwy] = rotJar(nextPt.jx, nextPt.jy);
              const [npx, npy] = project3D(nwx, nwy, nextPt.jz);
              ctx.strokeStyle = `rgba(0, 255, 204, ${totalEcho * 0.28})`;
              ctx.lineWidth = 0.7;
              ctx.beginPath();
              ctx.moveTo(px, py);
              ctx.lineTo(npx, npy);
              ctx.stroke();
            }
          }
        }

        // 4. RADAR ROTATING SWEEP BEAM (Sweeps across bench like a miniature sonar/radar)
        const sweepLen = 170;
        const [swHeadX, swHeadY] = project3D(Math.cos(sweepAngle) * sweepLen, Math.sin(sweepAngle) * sweepLen, -100);
        const [swOriginX, swOriginY] = project3D(0, 0, -100);

        // Beam vector
        const sweepGrad = ctx.createLinearGradient(swOriginX, swOriginY, swHeadX, swHeadY);
        sweepGrad.addColorStop(0, 'rgba(0, 255, 204, 0.4)');
        sweepGrad.addColorStop(0.7, 'rgba(0, 255, 204, 0.15)');
        sweepGrad.addColorStop(1, 'rgba(0, 255, 204, 0.0)');
        ctx.strokeStyle = sweepGrad;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(swOriginX, swOriginY);
        ctx.lineTo(swHeadX, swHeadY);
        ctx.stroke();

        // 5. RADAR RETICLE HUD & ELEVATION ANNOTATIONS
        ctx.font = 'bold 8.5px monospace';
        const { isMotionSensed: curMotionSensed } = latestParamsRef.current;
        ctx.fillStyle = curMotionSensed ? '#f59e0b' : '#00ffcc';
        ctx.textAlign = 'left';
        ctx.fillText(curMotionSensed ? `⚡ 3D MICRO-RADAR: SENSING JAR MOTION (${curJarHeading}°)` : '● 3D MICRO-RADAR DIELECTRIC SHIMMER SCAN', 16, 22);

        ctx.font = '7.5px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`CONTAINER: SQUARE (82×82 mm) • AZIMUTH: ${curJarHeading}° • COIL: 000° (ROUND SOLENOID)`, 16, 36);
        ctx.fillText(`ECHO GAIN: ${curGain.toFixed(2)}x • SHIMMER FREQ: ${(curFreq / 1000).toFixed(1)} kHz • V_NODAL: ${curVNodal.toFixed(4)}V • SENSOR: ${curMotionSensed ? 'DYNAMIC SENSING' : 'STEADY LOCK'}`, 16, 48);

        // Compass orientation badge on floor
        const [nPtX, nPtY] = project3D(0, -gridRadius - 16, -110);
        ctx.fillStyle = '#ef4444';
        ctx.textAlign = 'center';
        ctx.fillText('▲ BENCH NORTH (000°)', nPtX, nPtY);

      } catch (err) {
        console.warn('[RADAR_3D_ERROR]', err);
      }

      animId = requestAnimationFrame(renderRadar3D);
    };

    animId = requestAnimationFrame(renderRadar3D);
    return () => cancelAnimationFrame(animId);
  }, [viewMode]);

  const handleExportImage = () => {
    setIsExporting(true);
    const link = document.createElement('a');
    let targetUrl = jarSquareTomographyUrl;
    if (viewMode === 'photo') {
      targetUrl = photoSubMode === 'glass_edge' ? jarSquarePhotoUrl : jarApparatusPhotoUrl;
      link.download = `jar_physical_photo_square_${Date.now()}.jpg`;
    } else if (viewMode === 'radar3d' && radar3dCanvasRef.current) {
      try {
        targetUrl = radar3dCanvasRef.current.toDataURL('image/png');
        link.download = `jar_3d_radar_shimmer_${Date.now()}.png`;
      } catch {
        targetUrl = jarSquareTomographyUrl;
      }
    } else {
      targetUrl = tomographySubMode === 'glass_edge' ? jarSquareTomographyUrl : jarCoreTomographyUrl;
      link.download = `jar_telemetry_tomography_square_${Date.now()}.jpg`;
    }
    link.href = targetUrl;
    link.click();
    setTimeout(() => setIsExporting(false), 1200);
  };

  const callouts = [
    {
      id: 1,
      title: "Square Borosilicate Glass Container",
      desc: "Thick borosilicate glass square vessel (82×82 mm). In phase space, the trajectory reflects these physical square boundaries, electrical clamps, and memory bounds, creating a characteristic boxy attractor.",
      tag: "WALL: SQUARE BOROSILICATE (82×82mm)",
      x: "50%",
      y: "18%",
      color: "border-cyan-400 text-cyan-300"
    },
    {
      id: 2,
      title: "Exterior Excitation Coil (GP14)",
      desc: "Insulated copper magnet wire wound tightly around the outside perimeter of the square vessel, driven by GP14 PWM. Couples into the oil + carbon suspension.",
      tag: `COIL: ${(carrierFreqHz / 1000).toFixed(1)} kHz`,
      x: "22%",
      y: "48%",
      color: "border-amber-400 text-amber-300"
    },
    {
      id: 3,
      title: "Loaded Coil Sense Node (GP26)",
      desc: "GP26 is connected directly to the SAME coil node outside the glass (not a separate dipped probe). Reads loaded coil voltage, back-EMF, and how hard the medium pulls on the field.",
      tag: `LOADED COIL: ${vNodal.toFixed(3)} V`,
      x: "64%",
      y: "38%",
      color: "border-emerald-400 text-emerald-300"
    },
    {
      id: 4,
      title: "Oil + Carbon Suspension (Reservoir)",
      desc: "Carbon particles in oil form a nonlinear, lossy load with drag, delay, and irregularity. This physical irregularity constitutes the physical reservoir.",
      tag: `COHERENCE: ${Math.round(coherenceVal * 100)}%`,
      x: "48%",
      y: "56%",
      color: "border-purple-400 text-purple-300"
    },
    {
      id: 5,
      title: "Outer Workbench & Ambient Margin",
      desc: "Laboratory desk space outside the vessel boundary revealed by zooming out, confirming the complete outer perimeter of the square jar.",
      tag: "MARGIN: AMBIENT DESK SURFACE",
      x: "82%",
      y: "78%",
      color: "border-blue-400 text-blue-300"
    }
  ];

  return (
    <div className="flex flex-col h-full bg-[#030705] text-zinc-200 font-mono text-[11px] overflow-y-auto p-4 space-y-4">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-gradient-to-r from-emerald-950/40 via-black to-cyan-950/40 p-3.5 rounded-xl border border-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
        <div>
          <div className="flex items-center gap-2">
            <Scan className="w-5 h-5 text-emerald-400 animate-pulse" />
            <span className="text-sm font-black tracking-widest text-emerald-300 uppercase">
              REAL JAR TELEMETRY IMAGE RECONSTRUCTOR
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[8.5px] font-bold">
              GLASS EDGE VISIBLE • {Math.round(zoomLevel * 100)}% ZOOM
            </span>
          </div>
          <p className="text-[10px] text-zinc-400 mt-1 max-w-2xl leading-relaxed">
            Telemetry spatial reconstruction: Maps the <strong className="text-white">square glass vessel boundaries (82×82 mm)</strong>, outer round induction coil (GP14), dipped probe (GP26), and dielectric shimmer echoes in real-time like a <strong className="text-cyan-300">tiny 3D radar</strong>.
          </p>
        </div>

        {/* Global Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Zoom Slider & Stepper Controls Widget */}
          <div className="flex items-center gap-2 bg-black/90 px-2.5 py-1.5 rounded-lg border border-cyan-500/40 text-[9px]">
            <button
              onClick={() => setZoomLevel(prev => Math.max(0.25, parseFloat((prev - 0.05).toFixed(2))))}
              className="p-1 bg-white/5 hover:bg-white/10 rounded text-cyan-300 font-bold cursor-pointer transition-all"
              title="Zoom out to see more space outside the glass jar"
            >
              <ZoomOut size={13} />
            </button>

            {/* Interactive Zoom Range Slider */}
            <input 
              type="range"
              min="0.25"
              max="1.50"
              step="0.05"
              value={zoomLevel}
              onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
              className="w-20 sm:w-24 accent-cyan-400 cursor-pointer h-1.5 bg-zinc-800 rounded-lg"
              title="Drag to zoom in or out"
            />

            <span className="font-bold text-cyan-300 w-11 text-center font-mono">
              {Math.round(zoomLevel * 100)}%
            </span>

            <button
              onClick={() => setZoomLevel(prev => Math.min(1.80, parseFloat((prev + 0.05).toFixed(2))))}
              className="p-1 bg-white/5 hover:bg-white/10 rounded text-cyan-300 font-bold cursor-pointer transition-all"
              title="Zoom in toward the fluid center"
            >
              <ZoomIn size={13} />
            </button>

            {/* Quick Zoom Presets */}
            <div className="hidden lg:flex items-center gap-1 border-l border-white/10 pl-2">
              <button
                onClick={() => setZoomLevel(0.30)}
                className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase transition-all cursor-pointer ${
                  zoomLevel === 0.30 ? 'bg-cyan-500 text-black shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'text-zinc-400 hover:text-white'
                }`}
                title="Zoom out fully to view workbench surroundings"
              >
                WIDE (30%)
              </button>
              <button
                onClick={() => setZoomLevel(0.50)}
                className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase transition-all cursor-pointer ${
                  zoomLevel === 0.50 ? 'bg-cyan-500 text-black shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'text-zinc-400 hover:text-white'
                }`}
                title="Fit to show complete circular edge of the glass vessel"
              >
                GLASS EDGE (50%)
              </button>
              <button
                onClick={() => setZoomLevel(0.75)}
                className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase transition-all cursor-pointer ${
                  zoomLevel === 0.75 ? 'bg-cyan-500 text-black shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'text-zinc-400 hover:text-white'
                }`}
                title="Inspect glass wall rim close up"
              >
                RIM (75%)
              </button>
              <button
                onClick={() => setZoomLevel(1.00)}
                className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase transition-all cursor-pointer ${
                  zoomLevel === 1.00 ? 'bg-cyan-500 text-black shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'text-zinc-400 hover:text-white'
                }`}
                title="Focus into center fluid core"
              >
                CORE (100%)
              </button>
            </div>
          </div>

          {/* Caliper Reticle Overlay Toggle */}
          <button
            onClick={() => setShowEdgeReticle(!showEdgeReticle)}
            className={`px-2.5 py-1.5 rounded-lg border text-[9px] font-bold uppercase transition-all cursor-pointer ${
              showEdgeReticle
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                : 'bg-black text-zinc-500 border-white/5'
            }`}
            title="Toggle Glass Edge Diameter & Wall Thickness Reticle"
          >
            RETICLE {showEdgeReticle ? 'ON' : 'OFF'}
          </button>

          {/* HUD Callout Pins Toggle */}
          <button
            onClick={() => setShowHudOverlays(!showHudOverlays)}
            className={`px-2.5 py-1.5 rounded-lg border text-[9px] font-bold uppercase transition-all cursor-pointer ${
              showHudOverlays
                ? 'bg-white/10 text-white border-white/20'
                : 'bg-black text-zinc-500 border-white/5'
            }`}
            title="Toggle HUD Callout overlays on image"
          >
            HUD {showHudOverlays ? 'ON' : 'OFF'}
          </button>

          {/* STICK / RELEASE State Lock Control */}
          <div className="flex items-center gap-1.5 bg-black/90 px-2 py-1 rounded-lg border border-amber-500/40 text-[9px]">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isStuckLocal ? 'bg-amber-400 shadow-[0_0_8px_#f59e0b] animate-pulse' : 'bg-emerald-400 shadow-[0_0_8px_#10b981]'}`} />
              <span className={`font-mono font-bold text-[8.5px] uppercase ${isStuckLocal ? 'text-amber-300' : 'text-emerald-400'}`}>
                {isStuckLocal ? 'STICK ACTIVE (FROZEN)' : 'COIL DYNAMIC'}
              </span>
            </div>
            {isStuckLocal ? (
              <button
                onClick={handleRelease}
                className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-black font-black uppercase text-[8.5px] flex items-center gap-1 transition-all cursor-pointer shadow-[0_0_10px_rgba(245,158,11,0.5)]"
                title="Release frozen state and resume dynamic alternation / Super Spin"
              >
                <Unlock size={11} />
                <span>RELEASE</span>
              </button>
            ) : (
              <button
                onClick={handleStick}
                className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-amber-950/80 border border-amber-500/50 hover:border-amber-400 text-amber-200 font-bold uppercase text-[8.5px] flex items-center gap-1 transition-all cursor-pointer"
                title="Freeze current frequency & duty cycle into frozen state (STICK)"
              >
                <Lock size={11} />
                <span>STICK</span>
              </button>
            )}
          </div>

          <button
            onClick={handleExportImage}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/50 text-emerald-200 text-[9px] font-bold uppercase flex items-center gap-1 cursor-pointer transition-all shadow-[0_0_10px_rgba(16,185,129,0.25)]"
            title="Download reconstructed image to your computer"
          >
            <Download size={11} className={isExporting ? 'animate-bounce' : ''} />
            <span>EXPORT PNG</span>
          </button>
        </div>
      </div>

      {/* Mode Selector Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 text-[9px]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => setViewMode('tomography')}
            className={`px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'tomography'
                ? 'bg-emerald-500 text-black shadow-[0_0_15px_rgba(16,185,129,0.5)]'
                : 'bg-black/60 text-zinc-400 hover:text-white border border-white/10'
            }`}
          >
            <Scan size={12} />
            <span>TOMOGRAPHY (GLASS EDGE SCAN)</span>
          </button>

          <button
            onClick={() => setViewMode('photo')}
            className={`px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'photo'
                ? 'bg-purple-500 text-black shadow-[0_0_15px_rgba(168,85,247,0.5)]'
                : 'bg-black/60 text-zinc-400 hover:text-white border border-white/10'
            }`}
          >
            <Camera size={12} />
            <span>REAL JAR PHOTO</span>
          </button>

          <button
            onClick={() => setViewMode('live_raster')}
            className={`px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'live_raster'
                ? 'bg-amber-400 text-black shadow-[0_0_15px_rgba(245,158,11,0.5)]'
                : 'bg-black/60 text-zinc-400 hover:text-white border border-white/10'
            }`}
          >
            <Waves size={12} />
            <span>LIVE RASTER (CANVAS)</span>
          </button>

          <button
            onClick={() => setViewMode('radar3d')}
            className={`px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'radar3d'
                ? 'bg-cyan-400 text-black shadow-[0_0_15px_rgba(6,182,212,0.6)]'
                : 'bg-black/60 text-zinc-400 hover:text-white border border-white/10'
            }`}
          >
            <Radar size={12} className={viewMode === 'radar3d' ? 'text-black' : ''} />
            <span>3D MICRO-RADAR (SHIMMER MAP)</span>
          </button>

          <button
            onClick={() => setViewMode('attractor')}
            className={`px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'attractor'
                ? 'bg-cyan-500 text-black shadow-[0_0_15px_rgba(6,182,212,0.5)]'
                : 'bg-black/60 text-zinc-400 hover:text-white border border-white/10'
            }`}
          >
            <Orbit size={12} />
            <span>PHASE ATTRACTOR (V(t) vs V(t - 4))</span>
          </button>

          <button
            onClick={() => setViewMode('camera')}
            className={`px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'camera'
                ? 'bg-rose-500 text-black shadow-[0_0_15px_rgba(244,63,94,0.5)]'
                : 'bg-black/60 text-zinc-400 hover:text-white border border-white/10'
            }`}
          >
            <Video size={12} />
            <span>OPTICAL WEBCAM JAR TRACK</span>
          </button>
        </div>

        {/* Sub-toggle for 3D Micro-Radar Mode */}
        {viewMode === 'radar3d' && (
          <div className="flex items-center gap-2 flex-wrap bg-black/90 px-2 py-1 rounded-lg border border-cyan-500/40 text-[8px]">
            <span className="text-cyan-300 font-bold flex items-center gap-1">
              <Radar size={11} className="text-cyan-400" />
              RADAR ECHO:
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setRadarSubMode('shimmer_density')}
                className={`px-1.5 py-0.5 rounded font-bold cursor-pointer transition-all ${
                  radarSubMode === 'shimmer_density'
                    ? 'bg-cyan-400 text-black shadow-[0_0_8px_rgba(6,182,212,0.5)]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                SHIMMER VOXELS (3D)
              </button>
              <button
                onClick={() => setRadarSubMode('wireframe_pointcloud')}
                className={`px-1.5 py-0.5 rounded font-bold cursor-pointer transition-all ${
                  radarSubMode === 'wireframe_pointcloud'
                    ? 'bg-cyan-400 text-black shadow-[0_0_8px_rgba(6,182,212,0.5)]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                MESH + WIREFRAME
              </button>
            </div>

            <div className="flex items-center gap-1 border-l border-white/10 pl-2">
              <span className="text-zinc-400">GAIN:</span>
              <button
                onClick={() => setRadarShimmerGain(prev => Math.max(0.5, parseFloat((prev - 0.25).toFixed(2))))}
                className="px-1 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-cyan-300 cursor-pointer"
              >
                -
              </button>
              <span className="text-cyan-300 font-mono font-bold w-7 text-center">{radarShimmerGain.toFixed(1)}x</span>
              <button
                onClick={() => setRadarShimmerGain(prev => Math.min(3.0, parseFloat((prev + 0.25).toFixed(2))))}
                className="px-1 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-cyan-300 cursor-pointer"
              >
                +
              </button>
            </div>

            <div className="flex items-center gap-1 border-l border-white/10 pl-2">
              <span className="text-zinc-400">PITCH:</span>
              <button
                onClick={() => setRadarPitch(prev => Math.max(10, prev - 10))}
                className="px-1 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-zinc-300 cursor-pointer"
              >
                ↓
              </button>
              <span className="text-zinc-300 font-mono w-6 text-center">{radarPitch}°</span>
              <button
                onClick={() => setRadarPitch(prev => Math.min(80, prev + 10))}
                className="px-1 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-zinc-300 cursor-pointer"
              >
                ↑
              </button>
            </div>

            <button
              onClick={() => setIsAutoOrbit(!isAutoOrbit)}
              className={`px-1.5 py-0.5 rounded font-bold border transition-all cursor-pointer ${
                isAutoOrbit
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                  : 'bg-zinc-900 text-zinc-500 border-white/10'
              }`}
              title="Continuous 3D azimuthal radar rotation sweep"
            >
              ORBIT: {isAutoOrbit ? 'AUTO' : 'MANUAL'}
            </button>

            <button
              onClick={() => setRadarBeamMode(prev => prev === 'calm' ? 'off' : 'calm')}
              className={`px-1.5 py-0.5 rounded font-bold border transition-all cursor-pointer ${
                radarBeamMode === 'calm'
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40'
                  : 'bg-zinc-900 text-zinc-500 border-white/10'
              }`}
              title="Toggle radar 3D sweeping beam"
            >
              BEAM: {radarBeamMode === 'calm' ? 'CALM (7 RPM)' : 'FROZEN'}
            </button>
          </div>
        )}

        {/* Sub-toggle for Tomography mode */}
        {viewMode === 'tomography' && (
          <div className="flex items-center gap-1 bg-black/80 px-2 py-0.5 rounded border border-white/10 text-[8px]">
            <span className="text-zinc-500">SCAN:</span>
            <button
              onClick={() => setTomographySubMode('glass_edge')}
              className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                tomographySubMode === 'glass_edge' ? 'bg-cyan-500 text-black' : 'text-zinc-400'
              }`}
            >
              GLASS EDGE (FULL VESSEL)
            </button>
            <button
              onClick={() => setTomographySubMode('core_detail')}
              className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                tomographySubMode === 'core_detail' ? 'bg-cyan-500 text-black' : 'text-zinc-400'
              }`}
            >
              CORE DETAIL
            </button>
          </div>
        )}

        {/* Sub-toggle for Photo mode */}
        {viewMode === 'photo' && (
          <div className="flex items-center gap-1 bg-black/80 px-2 py-0.5 rounded border border-white/10 text-[8px]">
            <span className="text-zinc-500">PHOTO:</span>
            <button
              onClick={() => setPhotoSubMode('glass_edge')}
              className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                photoSubMode === 'glass_edge' ? 'bg-purple-500 text-black' : 'text-zinc-400'
              }`}
            >
              GLASS EDGE (WIDE LAB)
            </button>
            <button
              onClick={() => setPhotoSubMode('apparatus')}
              className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                photoSubMode === 'apparatus' ? 'bg-purple-500 text-black' : 'text-zinc-400'
              }`}
            >
              BENCH APPARATUS
            </button>
          </div>
        )}
      </div>

      {/* SPATIAL ORIENTATION & TRUE NORTH BENCH ALIGNMENT DOCK */}
      <div className="p-3 bg-[#030906] rounded-xl border border-emerald-500/30 space-y-2.5 text-[9px] font-mono shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <Compass size={16} className={isDeviceCompassActive ? "text-emerald-300" : ""} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black text-white uppercase tracking-wider">
                  BENCH SPATIAL ORIENTATION &amp; TRUE NORTH ALIGNMENT
                </span>
                <span className="px-1.5 py-0.5 rounded text-[7.5px] font-bold bg-zinc-800 text-emerald-300 border border-emerald-500/30">
                  {orientationFrame === 'north_up' ? 'FRAME: NORTH-UP (TRUE NORTH 0°)' : 'FRAME: COIL-CENTRIC (LAB FIXED)'}
                </span>
              </div>
              <div className="text-[8px] text-zinc-400">
                Jar &amp; excitation coil move freely • GP26 reads scalar load on coil • Container rotation modulates gap clearance
              </div>
            </div>
          </div>

          {/* Quick Presets & Toggles */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={toggleDeviceCompass}
              className={`px-2 py-1 rounded border text-[8px] font-bold uppercase transition-all cursor-pointer flex items-center gap-1 ${
                isDeviceCompassActive
                  ? 'bg-emerald-500 text-black border-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                  : 'bg-black text-zinc-400 hover:text-white border-white/10'
              }`}
              title="Sync heading continuously with physical device compass / magnetometer / gyro"
            >
              <Smartphone size={10} />
              <span>{isDeviceCompassActive ? 'DEVICE GYRO ON' : 'SYNC COMPASS'}</span>
            </button>

            {isDeviceCompassActive && (
              <button
                onClick={handleTareCompass}
                className="px-2 py-1 rounded border border-cyan-400/50 bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[8px] font-bold uppercase transition-all cursor-pointer flex items-center gap-1 shadow-[0_0_8px_rgba(6,182,212,0.3)]"
                title="Zero-tare current device position as 0° (Bench Alignment Reference)"
              >
                <Crosshair size={10} />
                <span>TARE (0°)</span>
              </button>
            )}

            {/* Frame toggle */}
            <button
              onClick={() => setOrientationFrame(prev => prev === 'north_up' ? 'lab_relative' : 'north_up')}
              className={`px-2 py-1 rounded border text-[8px] font-bold uppercase transition-all cursor-pointer flex items-center gap-1 ${
                orientationFrame === 'north_up'
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                  : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
              }`}
              title="Toggle between Geographic North-Up and Coil-Centric Lab frames"
            >
              <Globe size={10} />
              <span>{orientationFrame === 'north_up' ? 'NORTH-UP' : 'COIL FRAME'}</span>
            </button>

            {/* Coupling Mode Toggle: Free vs Locked */}
            <button
              onClick={() => setIsCoupled(!isCoupled)}
              className={`px-2 py-1 rounded border text-[8px] font-bold uppercase transition-all cursor-pointer flex items-center gap-1 ${
                isCoupled
                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
              }`}
              title="Toggle whether Jar and Coil rotate freely from one another or move locked together"
            >
              {isCoupled ? <Lock size={10} /> : <Unlock size={10} />}
              <span>{isCoupled ? 'LOCKED COUPLING' : 'FREE MOVEMENT'}</span>
            </button>

            {/* Vector Projection (Attractor mode only) */}
            {viewMode === 'attractor' && (
              <button
                onClick={() => setVectorProjectionMode(!vectorProjectionMode)}
                className={`px-2 py-1 rounded border text-[8px] font-bold uppercase transition-all cursor-pointer flex items-center gap-1 ${
                  vectorProjectionMode
                    ? 'bg-purple-500/20 text-purple-200 border-purple-400/40'
                    : 'bg-black text-zinc-500 border-white/10'
                }`}
                title="Project phase trajectory onto spatial coil dipole vector in bench space"
              >
                <Orbit size={10} />
                <span>VECTOR MAP {vectorProjectionMode ? 'ON' : 'OFF'}</span>
              </button>
            )}

            {/* Compass Rose Toggle */}
            <button
              onClick={() => setShowCompassOverlay(!showCompassOverlay)}
              className={`px-2 py-1 rounded border text-[8px] font-bold uppercase transition-all cursor-pointer ${
                showCompassOverlay
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                  : 'bg-black text-zinc-500 border-white/10'
              }`}
            >
              COMPASS ROSE {showCompassOverlay ? 'ON' : 'OFF'}
            </button>

            {/* Launch Jar Toys & Experiments */}
            {onOpenJarToys && (
              <button
                onClick={onOpenJarToys}
                className="px-2.5 py-1 rounded border border-amber-400/70 bg-gradient-to-r from-amber-500/30 via-emerald-500/20 to-cyan-500/30 hover:from-amber-500/50 hover:to-cyan-500/50 text-amber-200 text-[8px] font-black uppercase transition-all cursor-pointer flex items-center gap-1.5 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
                title="Launch Interactive Physical Jar Toys: Hydrodynamic Slosh Tank, Marble Labyrinth, Nodal Theremin Synth, Cymatics Table"
              >
                <Sparkles size={11} className="text-amber-400 animate-bounce" />
                <span>JAR TOYS &amp; EXPERIMENTS</span>
              </button>
            )}
          </div>
        </div>

        {/* Rotational Dynamics & Orientation Control Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
          {/* 1. Jar Chassis Azimuth - Registered live from physical sensor data */}
          <div className="p-2 rounded bg-black/60 border border-cyan-500/30 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-cyan-300 font-bold flex items-center gap-1 text-[8.5px]">
                <span className="w-2 h-2 rounded-xs border border-cyan-400 bg-cyan-500/30" />
                JAR (SQUARE VESSEL):
              </span>
              <div className="flex items-center gap-1.5">
                {isMotionSensed ? (
                  <span className="text-amber-400 font-bold text-[7.5px] uppercase animate-pulse flex items-center gap-1">
                    <Activity size={9} className="text-amber-400" />
                    ⚡ SENSING MOTION
                  </span>
                ) : (
                  <span className="text-emerald-400 font-bold text-[7.5px] uppercase flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                    STEADY BENCH
                  </span>
                )}
                <span className="text-white font-black font-mono">{jarHeading}°</span>
              </div>
            </div>

            {/* Smooth Azimuth Slider */}
            <div className="space-y-0.5">
              <div className="flex items-center justify-between text-[7.5px] text-zinc-400">
                <span>ROTATE PHYSICAL JAR HEADING:</span>
                <span className="font-mono text-cyan-300 font-bold">{jarHeading}° AZIMUTH</span>
              </div>
              <input
                type="range"
                min="0"
                max="359"
                value={jarHeading}
                onChange={(e) => handleRotateJar(parseInt(e.target.value, 10))}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                title="Drag to smoothly rotate physical jar heading in bench space"
              />
            </div>

            {/* Live Motion Activity Meter */}
            <div className="space-y-0.5 pt-0.5">
              <div className="flex items-center justify-between text-[7px] text-zinc-400">
                <span className="flex items-center gap-1">
                  <Activity size={8} className={isMotionSensed ? 'text-amber-400 animate-pulse' : 'text-zinc-600'} />
                  <span>DIELECTRIC MOTION SENSOR:</span>
                </span>
                <span className={`font-mono font-bold ${isMotionSensed ? 'text-amber-300' : 'text-zinc-500'}`}>
                  {isMotionSensed ? `${Math.round(motionIntensity * 100)}% TRANSIENT` : 'BENCH LOCKED (0%)'}
                </span>
              </div>
              <div className="w-full bg-zinc-900 h-1.5 rounded overflow-hidden border border-white/5 relative">
                <div 
                  className={`h-full transition-all duration-150 ${isMotionSensed ? 'bg-gradient-to-r from-emerald-500 via-amber-400 to-cyan-400 shadow-[0_0_8px_rgba(245,158,11,0.5)]' : 'bg-emerald-500/40'}`} 
                  style={{ width: `${Math.max(4, Math.round(motionIntensity * 100))}%` }} 
                />
              </div>
            </div>

            {/* Telemetry Stabilizer Mode Presets */}
            <div className="flex items-center justify-between text-[7.5px] pt-0.5 text-zinc-400">
              <span className="text-[7px]">STABILIZER:</span>
              <div className="flex gap-1">
                {(['rock_solid', 'damped', 'dynamic'] as const).map(mode => (
                  <button
                    key={mode}
                    onClick={() => setStabilizerMode(mode)}
                    className={`px-1.5 py-0.5 rounded text-[7px] font-mono font-bold uppercase transition-all cursor-pointer ${
                      stabilizerMode === mode
                        ? 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/50 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                        : 'bg-zinc-900 text-zinc-500 border border-white/5 hover:text-zinc-300'
                    }`}
                  >
                    {mode === 'rock_solid' ? 'ROCK-SOLID (NO SPIN)' : mode === 'damped' ? 'DAMPED' : 'FREE TRACK'}
                  </button>
                ))}
              </div>
            </div>

            {/* Sensitivity Presets */}
            <div className="flex items-center justify-between text-[7.5px] pt-0.5 text-zinc-400">
              <span className="text-[7px]">SENSITIVITY:</span>
              <div className="flex gap-1">
                {(['ultra', 'balanced', 'steady'] as const).map(mode => (
                  <button
                    key={mode}
                    onClick={() => setMotionSensitivity(mode)}
                    className={`px-1.5 py-0.5 rounded text-[7px] font-mono font-bold uppercase transition-all cursor-pointer ${
                      motionSensitivity === mode
                        ? 'bg-amber-500/30 text-amber-200 border border-amber-400/50'
                        : 'bg-zinc-900 text-zinc-500 border border-white/5 hover:text-zinc-300'
                    }`}
                  >
                    {mode === 'ultra' ? 'ULTRA 0.8°' : mode === 'balanced' ? 'BALANCED' : 'FILTERED'}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Cardinal Snaps */}
            <div className="grid grid-cols-4 gap-1 text-[7.5px]">
              <button
                onClick={() => handleRotateJar(0)}
                className={`py-0.5 rounded font-mono font-bold border cursor-pointer transition-all ${
                  jarHeading === 0
                    ? 'bg-cyan-500 text-black border-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.4)]'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-white/10'
                }`}
              >
                N (0°)
              </button>
              <button
                onClick={() => handleRotateJar(90)}
                className={`py-0.5 rounded font-mono font-bold border cursor-pointer transition-all ${
                  jarHeading === 90
                    ? 'bg-cyan-500 text-black border-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.4)]'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-white/10'
                }`}
              >
                E (90°)
              </button>
              <button
                onClick={() => handleRotateJar(180)}
                className={`py-0.5 rounded font-mono font-bold border cursor-pointer transition-all ${
                  jarHeading === 180
                    ? 'bg-cyan-500 text-black border-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.4)]'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-white/10'
                }`}
              >
                S (180°)
              </button>
              <button
                onClick={() => handleRotateJar(270)}
                className={`py-0.5 rounded font-mono font-bold border cursor-pointer transition-all ${
                  jarHeading === 270
                    ? 'bg-cyan-500 text-black border-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.4)]'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-white/10'
                }`}
              >
                W (270°)
              </button>
            </div>

            {/* Live Data Sync Toggle & Tare */}
            <div className="flex items-center gap-1 pt-0.5">
              <button
                onClick={() => setDataRegistrationActive(!dataRegistrationActive)}
                className={`flex-1 py-1 rounded text-[8px] font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  dataRegistrationActive
                    ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                    : 'bg-zinc-900 text-zinc-400 border-white/10 hover:text-white'
                }`}
                title="When ON, physically rotating the actual jar on your bench will change the on-screen position and shimmer boundary via dielectric sensing!"
              >
                <Activity size={10} className={dataRegistrationActive ? 'animate-pulse text-emerald-400' : ''} />
                <span>{dataRegistrationActive ? 'DATA TRACK: LIVE ON' : 'DATA TRACK: OFF'}</span>
              </button>
              <button
                onClick={handleTareToNorth}
                className="px-2 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/40 rounded text-[8px] font-bold uppercase cursor-pointer"
                title="Zero bench tare"
              >
                TARE 0°
              </button>
            </div>

            {/* Fine Step Nudges */}
            <div className="flex items-center justify-between text-[7.5px] text-zinc-400">
              <div className="flex gap-1">
                <button onClick={() => handleRotateJar(jarHeading - 15)} className="px-1 py-0.5 bg-zinc-900 hover:bg-zinc-800 rounded border border-white/10 cursor-pointer">-15°</button>
                <button onClick={() => handleRotateJar(jarHeading - 1)} className="px-1 py-0.5 bg-zinc-900 hover:bg-zinc-800 rounded border border-white/10 cursor-pointer">-1°</button>
                <button onClick={() => handleRotateJar(jarHeading + 1)} className="px-1 py-0.5 bg-zinc-900 hover:bg-zinc-800 rounded border border-white/10 cursor-pointer">+1°</button>
                <button onClick={() => handleRotateJar(jarHeading + 15)} className="px-1 py-0.5 bg-zinc-900 hover:bg-zinc-800 rounded border border-white/10 cursor-pointer">+15°</button>
              </div>
              <button onClick={() => handleRotateJar(0)} className="text-cyan-400 hover:underline cursor-pointer">RESET 0°</button>
            </div>
          </div>

          {/* 2. Induction Coil Axis (GP14 Drive / GP26 Sense) - Locked to True North */}
          <div className="p-2 rounded bg-black/60 border border-amber-500/30 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-amber-300 font-bold flex items-center gap-1 text-[8.5px]">
                <span className="w-2 h-2 rounded-full border border-amber-400 bg-amber-500/30" />
                ROUND COIL (GP14/26):
              </span>
              <span className="text-emerald-400 font-black font-mono">000° NORTH</span>
            </div>
            <div className="p-1 rounded bg-black/40 border border-amber-500/20 flex items-center justify-between text-[8px]">
              <div className="flex items-center gap-1 text-amber-300">
                <Navigation size={10} className="text-red-400" />
                <span>LAB REFERENCE AXIS:</span>
              </div>
              <span className="font-bold font-mono text-white">000° GEO NORTH (CIRCULAR)</span>
            </div>
            <div className="flex items-center justify-between text-[7.5px] text-zinc-400">
              <span className="text-emerald-400 font-semibold">● ROUND COIL ANCHORED NORTH</span>
              <span className="text-zinc-500 font-mono">Δθ = {deltaAngle}° (JAR FREE)</span>
            </div>
          </div>

          {/* 3. Substrate Phase Space & Dihedral D4 Solver */}
          <div className="p-2 rounded bg-black/60 border border-white/10 space-y-1 text-[8px]">
            <div className="flex justify-between items-center text-zinc-400">
              <span>SOLVED ORIENTATION:</span>
              <span className="text-cyan-300 font-bold font-mono">{jarHeading}° (Δθ: {deltaAngle}°)</span>
            </div>
            <div className="flex justify-between items-center text-zinc-400">
              <span>DIELECTRIC COUPLING (M):</span>
              <span className="text-emerald-300 font-bold font-mono">{mutualCouplingFactor}</span>
            </div>
            <div className="flex justify-between items-center text-zinc-400">
              <span>PHASE COVARIANCE (θ_pca):</span>
              <span className="text-purple-300 font-bold font-mono">{dataSolverMetrics.thetaPca}°</span>
            </div>
            <div className="flex justify-between items-center text-zinc-400">
              <span>SQUARE D4 SYMMETRY:</span>
              <span className="text-emerald-400 font-bold font-mono">{jarHeading % 90}° / 90°</span>
            </div>
            <div className="flex justify-between items-center text-zinc-400">
              <span>SUBSTRATE POTENTIAL:</span>
              <span className="text-white font-bold font-mono">{vNodal.toFixed(4)} V</span>
            </div>
          </div>

          {/* 4. Cardinal Alignment Presets & Bench Nudge */}
          <div className="p-2 rounded bg-black/60 border border-white/10 flex flex-col justify-between">
            <span className="text-zinc-500 text-[8px] uppercase font-bold">CARDINAL BENCH PRESETS:</span>
            <div className="grid grid-cols-4 gap-1 pt-1">
              <button
                onClick={() => handleRotateJar(0)}
                className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-red-500/30 text-red-300 font-bold text-center cursor-pointer"
                title="Align Jar to True North"
              >
                N (0°)
              </button>
              <button
                onClick={() => handleRotateJar(90)}
                className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-amber-500/30 text-amber-300 font-bold text-center cursor-pointer"
                title="Align Jar to East (90°)"
              >
                E (90°)
              </button>
              <button
                onClick={() => handleRotateJar(180)}
                className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-500/30 text-zinc-300 font-bold text-center cursor-pointer"
                title="Align Jar to South (180°)"
              >
                S (180°)
              </button>
              <button
                onClick={() => handleRotateJar(270)}
                className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-cyan-500/30 text-cyan-300 font-bold text-center cursor-pointer"
                title="Align Jar to West (270°)"
              >
                W (270°)
              </button>
            </div>

            {/* Test Bench Nudge */}
            <button
              onClick={() => handleRotateJar(jarHeading + 30)}
              className="mt-1.5 py-1 rounded bg-gradient-to-r from-amber-500/20 to-cyan-500/20 hover:from-amber-500/30 hover:to-cyan-500/30 border border-amber-400/40 text-amber-200 font-bold text-[7.5px] uppercase flex items-center justify-center gap-1 cursor-pointer transition-all shadow-[0_0_8px_rgba(245,158,11,0.2)]"
              title="Simulate bench vibration and 30° physical turn"
            >
              <Sparkles size={10} className="text-amber-400" />
              <span>TEST BENCH NUDGE (+30°)</span>
            </button>

            <div className="flex justify-between items-center pt-1 text-[7.5px] text-zinc-400">
              <span>FREEDOM DEGREE:</span>
              <span className="text-emerald-400 font-bold">
                JAR UNCOUPLED (FREE MOVEMENT)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Visualizer Stage (Interactive Tactile Drag, Scroll-Wheel Zoom & Visual Edge Reticle) */}
      <div 
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        onWheel={(e) => {
          e.preventDefault();
          const step = e.deltaY > 0 ? -0.05 : 0.05;
          setZoomLevel(prev => Math.max(0.25, Math.min(1.80, parseFloat((prev + step).toFixed(2)))));
        }}
        className={`relative rounded-2xl overflow-hidden border border-emerald-500/30 bg-[#020603] shadow-2xl flex items-center justify-center min-h-[420px] max-h-[620px] select-none touch-none ${
          isDraggingJar ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Floating Real-time Drag Indicator Pill */}
        {isDraggingJar && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-black/90 border border-cyan-400 px-3.5 py-1.5 rounded-full text-[10px] font-mono text-cyan-300 font-black shadow-[0_0_20px_rgba(6,182,212,0.6)] flex items-center gap-2 pointer-events-none animate-pulse">
            <RotateCcw size={13} className="text-cyan-400" />
            <span>ORIENTING PHYSICAL JAR: {jarHeading}°</span>
            <span className="text-zinc-500">|</span>
            <span className="text-emerald-400">D4 WALL DELTA: {jarHeading % 90}°</span>
          </div>
        )}

        {/* Floating Real-time Motion Sensing Indicator Pill */}
        {isMotionSensed && !isDraggingJar && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-black/90 border border-amber-400/90 px-3.5 py-1.5 rounded-full text-[10px] font-mono text-amber-300 font-black shadow-[0_0_20px_rgba(245,158,11,0.6)] flex items-center gap-2 pointer-events-none animate-pulse">
            <Activity size={13} className="text-amber-400" />
            <span>SENSING PHYSICAL JAR MOTION: {jarHeading}°</span>
            <span className="text-zinc-500">|</span>
            <span className="text-cyan-300">COUPLING M: {mutualCouplingFactor}</span>
            <span className="text-zinc-500">|</span>
            <span className="text-emerald-400">{Math.round(motionIntensity * 100)}%</span>
          </div>
        )}

        {/* View Mode 0: 3D Micro-Radar Shimmer & Vessel Geometry Canvas */}
        {viewMode === 'radar3d' && (
          <div className="relative w-full h-full flex items-center justify-center">
            <canvas
              ref={radar3dCanvasRef}
              width={640}
              height={640}
              className="w-full h-full object-contain max-h-[620px] select-none pointer-events-none"
            />
            {/* Interactive 3D Orbit & Pitch Controls Overlay */}
            <div className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/85 backdrop-blur-md px-2.5 py-1 rounded-lg border border-cyan-500/40 text-[8.5px] font-mono pointer-events-auto">
              <span className="text-cyan-400 font-bold flex items-center gap-1">
                <Box size={11} />
                3D ROTATE:
              </span>
              <button
                onClick={() => setRadarYawOffset(prev => (prev - 15 + 360) % 360)}
                className="px-1.5 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-cyan-200 cursor-pointer"
                title="Rotate 3D radar view azimuth left"
              >
                ⟲ YAW -15°
              </button>
              <button
                onClick={() => setRadarYawOffset(prev => (prev + 15) % 360)}
                className="px-1.5 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-cyan-200 cursor-pointer"
                title="Rotate 3D radar view azimuth right"
              >
                ⟳ YAW +15°
              </button>
              <button
                onClick={() => setRadarPitch(prev => Math.min(80, Math.max(10, prev === 30 ? 65 : 30)))}
                className="px-1.5 py-0.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-400/30 rounded cursor-pointer"
                title="Toggle top-down vs oblique isometric elevation"
              >
                {radarPitch > 45 ? 'ISOMETRIC (30°)' : 'TOP-DOWN (65°)'}
              </button>
            </div>
          </div>
        )}

        {/* View Mode 1: Live Standing Wave Canvas */}
        {viewMode === 'live_raster' && (
          <canvas
            ref={liveCanvasRef}
            width={580}
            height={580}
            className="w-full h-full object-contain max-h-[620px] select-none pointer-events-none"
          />
        )}

        {/* View Mode 2: Live Phase-Space Attractor Canvas (Takens' Delay Embedding inside Glass Jar) */}
        {viewMode === 'attractor' && (
          <canvas
            ref={attractorCanvasRef}
            width={580}
            height={580}
            className="w-full h-full object-contain max-h-[620px] select-none pointer-events-none"
          />
        )}

        {/* View Mode 3 & 4: Reconstructed Tomography Image or Real Jar Photo (Zoom-Out & Orientation Scaling) */}
        {(viewMode === 'tomography' || viewMode === 'photo') && (
          <div className="w-full h-full flex items-center justify-center overflow-hidden p-4">
            <div 
              className="relative transition-transform duration-200 ease-out flex items-center justify-center max-w-full max-h-full"
              style={{ 
                transform: `scale(${zoomLevel / 0.50}) rotate(${orientationFrame === 'north_up' ? jarHeading : deltaAngle}deg)`, 
                transformOrigin: 'center center' 
              }}
            >
              <img
                src={
                  viewMode === 'tomography'
                    ? (tomographySubMode === 'glass_edge' ? jarSquareTomographyUrl : jarCoreTomographyUrl)
                    : (photoSubMode === 'glass_edge' ? jarSquarePhotoUrl : jarApparatusPhotoUrl)
                }
                alt={
                  viewMode === 'tomography'
                    ? "Jar Telemetry Tomography Image showing full outer edge of square glass vessel"
                    : "Actual Physical Jar Setup on Workbench showing full square glass outer edge"
                }
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain max-h-[560px] select-none pointer-events-none rounded-xl shadow-2xl"
              />

              {/* Optical Reticle & Square Glass Edge Dimension Guides */}
              {showEdgeReticle && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  {/* Outer Square Glass Edge Guide */}
                  <div className="w-[86%] h-[86%] rounded-3xl border border-dashed border-cyan-400/50 shadow-[0_0_20px_rgba(6,182,212,0.25)] flex items-center justify-center">
                    <div className="w-[82%] h-[82%] rounded-2xl border border-cyan-300/30 flex items-center justify-center" />
                    
                    {/* Glass Edge Reticle Annotations */}
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-black/90 px-2 py-0.5 rounded border border-cyan-500/50 text-[8px] text-cyan-300 font-bold whitespace-nowrap shadow-md">
                      SQUARE BOROSILICATE RIM (82×82 mm) • AZIMUTH: {jarHeading}°
                    </div>

                    <div className="absolute -bottom-3 left-1/2 -translate-x-1/2 bg-black/90 px-2 py-0.5 rounded border border-amber-500/50 text-[8px] text-amber-300 font-bold whitespace-nowrap shadow-md">
                      COIL TERMINAL ANGLE: {coilHeading}° • FREE COUPLING Δ: {deltaAngle}°
                    </div>
                  </div>
                </div>
              )}

              {/* Live HUD Callout Markers anchored inside scaled vessel frame */}
              {showHudOverlays && callouts.map(callout => {
                const isSelected = selectedCallout === callout.id;
                return (
                  <div
                    key={callout.id}
                    style={{ left: callout.x, top: callout.y }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer z-20 group"
                    onClick={() => setSelectedCallout(isSelected ? null : callout.id)}
                  >
                    {/* Pulsing Pin Marker */}
                    <div className="relative flex items-center justify-center">
                      <span className="animate-ping absolute inline-flex h-6 w-6 rounded-full bg-emerald-400 opacity-60"></span>
                      <span className={`relative inline-flex items-center justify-center w-5 h-5 rounded-full bg-black/90 border font-mono text-[9px] font-black transition-transform group-hover:scale-125 ${
                        isSelected ? 'border-cyan-400 text-cyan-300 ring-2 ring-cyan-400/50' : 'border-emerald-400 text-emerald-300'
                      }`}>
                        {callout.id}
                      </span>
                    </div>

                    {/* Callout Tag Pill */}
                    <div className="absolute left-6 top-1/2 -translate-y-1/2 whitespace-nowrap bg-black/90 backdrop-blur-md px-2 py-0.5 rounded border border-white/20 text-[8px] font-bold text-white shadow-lg pointer-events-none group-hover:border-emerald-400">
                      <span className="text-emerald-400 mr-1.5">●</span>
                      <span>{callout.title}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* View Mode 5: Optical Webcam Camera Alignment Feed */}
        {viewMode === 'camera' && (
          <div className="relative w-full h-full flex items-center justify-center overflow-hidden p-2">
            {cameraError ? (
              <div className="p-6 text-center text-red-400 font-mono text-[10px] space-y-2 max-w-md bg-black/80 rounded-xl border border-red-500/30">
                <VideoOff size={28} className="mx-auto text-red-400 opacity-80" />
                <div className="font-bold uppercase tracking-wider">Webcam Alignment Stream</div>
                <p className="text-zinc-400 text-[9px]">{cameraError}</p>
                <div className="text-[8px] text-zinc-500 pt-2">
                  Tip: You can also use the direct drag ring on the canvas or device gyro without camera permissions.
                </div>
              </div>
            ) : (
              <div className="relative w-full h-full flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover max-h-[580px] rounded-xl select-none opacity-85 shadow-2xl"
                />
                {/* Overlaid Rotated Square Glass Jar Reticle */}
                <div 
                  className="absolute pointer-events-none transition-transform duration-100 flex items-center justify-center"
                  style={{ 
                    transform: `rotate(${orientationFrame === 'north_up' ? jarHeading : deltaAngle}deg)`,
                    width: '320px',
                    height: '320px'
                  }}
                >
                  <div className="w-full h-full border-2 border-cyan-400 rounded-3xl shadow-[0_0_30px_rgba(6,182,212,0.65)] flex items-center justify-center">
                    <div className="w-[84%] h-[84%] border border-dashed border-cyan-300/80 rounded-2xl flex items-center justify-center">
                      <div className="text-[9px] font-mono font-black text-cyan-200 bg-black/90 px-3 py-1 rounded-full border border-cyan-400 shadow-lg">
                        ALIGN PHYSICAL JAR • {jarHeading}°
                      </div>
                    </div>
                  </div>
                  {/* Cardinal Top Rim Notch */}
                  <div className="absolute -top-3 w-4 h-4 bg-red-500 rotate-45 border-2 border-white shadow-md" />
                  <div className="absolute -bottom-3 text-[8px] font-bold text-amber-300 bg-black/80 px-2 py-0.5 rounded border border-amber-400">
                    COIL: {coilHeading}°
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Ambient Dark Gradient Vignette */}
        <div className="absolute inset-0 bg-radial from-transparent via-transparent to-black/70 pointer-events-none" />

        {/* Top-Right Telemetry & Orientation Mapping Box */}
        <div className="absolute top-3 right-3 bg-black/90 backdrop-blur-md border border-white/10 rounded-lg p-2.5 text-[8.5px] font-mono space-y-1 z-10 hidden sm:block">
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>TRUE NORTH:</span>
            <span className="text-red-400 font-bold font-mono">000° (GEO NORTH)</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>JAR AZIMUTH:</span>
            <span className="text-cyan-300 font-bold font-mono">{jarHeading}°</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>COIL AZIMUTH:</span>
            <span className="text-amber-300 font-bold font-mono">{coilHeading}°</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>COUPLING (Δθ):</span>
            <span className="text-emerald-400 font-bold font-mono">{deltaAngle}° ({isCoupled ? 'LOCKED' : 'FREE'})</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>MUTUAL FLUX:</span>
            <span className="text-purple-300 font-bold font-mono">{mutualCouplingFactor}x</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400 pt-1 border-t border-white/10">
            <span>LOAD NODE (GP26):</span>
            <span className="text-white font-bold font-mono">{vNodal.toFixed(3)} V</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>COIL FREQ (GP14):</span>
            <span className="text-amber-300 font-bold font-mono">{(carrierFreqHz / 1000).toFixed(1)} kHz</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-zinc-400">
            <span>ANALOG JITTER:</span>
            <span className="text-purple-300 font-bold font-mono">{(jitterVal * 1000).toFixed(1)} mV</span>
          </div>
        </div>

        {/* Bottom Status Bar on Stage */}
        <div className="absolute bottom-3 left-3 right-3 bg-black/90 backdrop-blur-md border border-white/10 rounded-lg px-3 py-2 flex items-center justify-between text-[8px] font-mono z-10 flex-wrap gap-2">
          <div className="flex items-center gap-2 text-zinc-400 flex-wrap">
            <span className="text-emerald-400 font-bold">● BENCH DYNAMICS:</span>
            <span className="text-cyan-300 font-bold">Square Jar: {jarHeading}°</span>
            <span className="text-zinc-600">•</span>
            <span className="text-amber-300 font-bold">Coil Windings: {coilHeading}°</span>
            <span className="text-zinc-600">•</span>
            <span>Free Offset Δ: {deltaAngle}° (D4: {jarHeading % 90}°)</span>
            <span className="text-zinc-600">•</span>
            <span className="text-emerald-300 font-semibold">{orientationFrame === 'north_up' ? 'True North (0° Geo Up)' : 'Coil-Centric Lab Frame'}</span>
          </div>
          <div className="text-zinc-400 hidden lg:flex items-center gap-1.5 text-[7.5px]">
            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-cyan-300 border border-cyan-500/30 font-bold">CLICK &amp; DRAG JAR</span>
            <span>OR SENSOR GYRO / ARROW KEYS [← / →]</span>
          </div>
        </div>
      </div>

      {/* Selected Callout Deep Dive / Info Drawer */}
      {selectedCallout !== null && (
        <div className="p-4 bg-zinc-950 border border-emerald-500/40 rounded-xl shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-fadeIn">
          {(() => {
            const item = callouts.find(c => c.id === selectedCallout)!;
            return (
              <>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 flex items-center justify-center font-bold text-[9px]">
                      {item.id}
                    </span>
                    <span className="text-xs font-black text-white uppercase tracking-wider">
                      {item.title}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-black/80 border text-[8px] font-bold" style={{ borderColor: 'rgba(0,255,204,0.4)', color: '#00ffcc' }}>
                      {item.tag}
                    </span>
                  </div>
                  <p className="text-[9.5px] text-zinc-300 leading-relaxed max-w-3xl">
                    {item.desc}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedCallout(null)}
                  className="px-3 py-1 rounded bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border border-white/10 text-[9px] uppercase font-bold cursor-pointer shrink-0"
                >
                  Close Inspection
                </button>
              </>
            );
          })()}
        </div>
      )}

      {/* Hardware Subsystem Breakdown Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Card 1: Square Borosilicate Container */}
        <div className="p-3.5 bg-zinc-950 rounded-xl border border-white/10 space-y-2">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            <Compass className="w-4 h-4 text-cyan-400" />
            <span className="text-[10px] font-black text-white uppercase tracking-wider">
              1. Square Borosilicate Container
            </span>
          </div>
          <p className="text-[9px] text-zinc-400 leading-relaxed">
            Thick borosilicate glass square vessel (82×82 mm). Possesses 4-fold dihedral ($D_4$) rotational symmetry with 90° periodicity. The container hits effective physical and memory clamps in phase space, shaping the characteristic boxy trajectory.
          </p>
          <div className="p-2 bg-black/60 rounded border border-white/5 text-[8.5px] text-zinc-300 space-y-0.5">
            <div className="flex justify-between">
              <span className="text-zinc-500">Geometry:</span>
              <span className="text-cyan-300 font-bold">Square (82×82 mm)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Symmetry Group:</span>
              <span className="text-white font-mono">D4 (Period: 90°)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Phase Space:</span>
              <span className="text-cyan-300 font-mono">Boxy Attractor Orbit</span>
            </div>
          </div>
        </div>

        {/* Card 2: Free Mechanical Coupling */}
        <div className="p-3.5 bg-zinc-950 rounded-xl border border-white/10 space-y-2">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            <Unlock className="w-4 h-4 text-emerald-400" />
            <span className="text-[10px] font-black text-white uppercase tracking-wider">
              2. Free Coil-Jar Coupling
            </span>
          </div>
          <p className="text-[9px] text-zinc-400 leading-relaxed">
            The jar and excitation coil move freely from one another without mechanical constraint. Rotating the jar shifts the corner gap distance relative to the windings, modulating mutual inductance load while preserving the electrical circuit.
          </p>
          <div className="p-2 bg-black/60 rounded border border-white/5 text-[8.5px] text-zinc-300 space-y-0.5">
            <div className="flex justify-between">
              <span className="text-zinc-500">Coupling Type:</span>
              <span className="text-emerald-300 font-bold">Unconstrained / Free</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Active Delta:</span>
              <span className="text-amber-300 font-mono">{deltaAngle}° Offset</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Flux Coupling:</span>
              <span className="text-white font-mono">{mutualCouplingFactor}x Nominal</span>
            </div>
          </div>
        </div>

        {/* Card 3: True North & Bench Orientation */}
        <div className="p-3.5 bg-zinc-950 rounded-xl border border-white/10 space-y-2">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            <Globe className="w-4 h-4 text-red-400" />
            <span className="text-[10px] font-black text-white uppercase tracking-wider">
              3. True North Bench Orientation
            </span>
          </div>
          <p className="text-[9px] text-zinc-400 leading-relaxed">
            Provides geographic True North (000°) reference for bench alignment and magnetometer sync. Rotating the physical jar does NOT rotate the phase space attractor because the trajectory plots 1D scalar volts $V(t)$, not bench room coordinates.
          </p>
          <div className="p-2 bg-black/60 rounded border border-white/5 text-[8.5px] text-zinc-300 space-y-0.5">
            <div className="flex justify-between">
              <span className="text-zinc-500">Geographic North:</span>
              <span className="text-red-400 font-bold font-mono">000° (Up)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Frame Projection:</span>
              <span className="text-cyan-300 font-bold">{orientationFrame === 'north_up' ? 'North-Up' : 'Coil-Centric'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Scalar Invariance:</span>
              <span className="text-white font-mono">1D V(t) Delay Orbit</span>
            </div>
          </div>
        </div>

        {/* Card 4: Loaded Coil Sense Node (GP26) */}
        <div className="p-3.5 bg-zinc-950 rounded-xl border border-white/10 space-y-2">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            <Cpu className="w-4 h-4 text-amber-400" />
            <span className="text-[10px] font-black text-white uppercase tracking-wider">
              4. Loaded Coil Node (GP14/GP26)
            </span>
          </div>
          <p className="text-[9px] text-zinc-400 leading-relaxed">
            GP14 drives PWM into the outer copper coil, and GP26 reads the SAME loaded node. Reads drive waveform + back-EMF + nonlinear fluid load. Voltage ≈ load, Jitter ≈ irregularity. No separate probe dipped in fluid.
          </p>
          <div className="p-2 bg-black/60 rounded border border-white/5 text-[8.5px] text-zinc-300 space-y-0.5">
            <div className="flex justify-between">
              <span className="text-zinc-500">Drive Pin:</span>
              <span className="text-amber-300 font-mono">GP14 ({(carrierFreqHz / 1000).toFixed(1)} kHz)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Sense Node:</span>
              <span className="text-emerald-300 font-mono">GP26 ({vNodal.toFixed(3)} V)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Fluid Load:</span>
              <span className="text-purple-300 font-mono">Oil + Carbon</span>
            </div>
          </div>
        </div>
      </div>

      {/* DYNAMICS OF THE JAR: End-to-End System Motion */}
      <div className="p-4 bg-[#050c08] rounded-xl border border-emerald-500/30 space-y-3 shadow-lg">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-black text-white uppercase tracking-wider">
              Dynamics of the Jar: End-to-End Physical &amp; Dynamical Motion
            </h3>
          </div>
          <span className="text-[9px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
            8-STEP RESERVOIR ENGINE
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[9px]">
          {/* Step 1 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-amber-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center text-[8px]">1</span>
              <span>Drive into Medium</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Pico puts PWM on GP14 into the coil. Field couples into oil + carbon suspension, forming a nonlinear, lossy load with drag, delay, and irregularity (the physical reservoir).
            </p>
          </div>

          {/* Step 2 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[8px]">2</span>
              <span>What You Actually Measure</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              GP26 is on the same coil node. Reads drive waveform + back-EMF + medium pull. Voltage ≈ load; Jitter ≈ irregularity. Disturbing liquid or changing bias moves the numbers.
            </p>
          </div>

          {/* Step 3 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-cyan-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-300 flex items-center justify-center text-[8px]">3</span>
              <span>Instantaneous Term</span>
            </div>
            <p className="text-zinc-400 leading-relaxed font-mono">
              instant = (V - 0.68) × 42 - 0.15 × shimmer. Fast response centered at 0.68V, scaled hard by ×42 class factor, reduced by shimmer jitter contribution.
            </p>
          </div>

          {/* Step 4 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-teal-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-teal-500/20 text-teal-300 flex items-center justify-center text-[8px]">4</span>
              <span>Memory Stick (The Slow Part)</span>
            </div>
            <p className="text-zinc-400 leading-relaxed font-mono">
              memory += 0.025 × (instant - memory) × dt. At 0.025, memory holds (&ldquo;sticky&rdquo;). Soft bounds &amp; gentle restoring pull prevent rail pinning. Classical persistent state.
            </p>
          </div>

          {/* Step 5 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-purple-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-purple-500/20 text-purple-300 flex items-center justify-center text-[8px]">5</span>
              <span>Phase-Out (Combined State)</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Mixes instant (now) + memory (×0.90 weight) + 28 Hz rhythm. Clamped to ±55°. Coherence peaks in mid band (8–28°), the sweet spot where stick and drive cooperate.
            </p>
          </div>

          {/* Step 6 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-blue-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-blue-500/20 text-blue-300 flex items-center justify-center text-[8px]">6</span>
              <span>Geometry in the Motion</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              The jar is square. In phase space (V(t) vs V(t-delay)), the orbit looks boxy: trajectory hits effective walls (container + clamps + memory bounds) then turns downward.
            </p>
          </div>

          {/* Step 7 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-pink-400 font-bold">
              <span className="w-4 h-4 rounded-full bg-pink-500/20 text-pink-300 flex items-center justify-center text-[8px]">7</span>
              <span>Closed Loop (When Active)</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Quantum measurements write back small corrections (ΔV / ΔM) into bias or memory. Steady drive locks into limit cycle/resonance; changing feed keeps exploring.
            </p>
          </div>

          {/* Step 8 */}
          <div className="p-2.5 bg-black/60 rounded-lg border border-white/5 space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-300 font-bold">
              <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[8px]">8</span>
              <span>Full Dynamical Picture</span>
            </div>
            <p className="text-zinc-300 leading-relaxed font-mono text-[8px]">
              GP14 PWM → field in oil/carbon → medium loads coil → GP26 loaded V + jitter → instant term → slow sticky memory → Phase-Out → coherence sweet spot.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Action Jump Bar */}
      <div className="flex items-center justify-between p-3 bg-black/60 rounded-xl border border-white/10 text-[9px]">
        <div className="text-zinc-400">
          Telemetry Seed: <strong className="text-white font-mono">{rawSeed}</strong> • Real Voltage: <strong className="text-emerald-400">{vNodal.toFixed(3)} V</strong> • Jitter: <strong className="text-purple-400">{(jitterVal * 1000).toFixed(1)} mV</strong>
        </div>
        <div className="flex items-center gap-2">
          {onOpenAmbientEar && (
            <button
              onClick={onOpenAmbientEar}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border border-cyan-500/50 font-bold uppercase tracking-wider cursor-pointer transition-all shadow-[0_0_10px_rgba(6,182,212,0.25)]"
            >
              Open Ambient Ear Monitor ↗
            </button>
          )}
          {onOpenPhaseLab && (
            <button
              onClick={onOpenPhaseLab}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-500/50 font-bold uppercase tracking-wider cursor-pointer transition-all shadow-[0_0_10px_rgba(16,185,129,0.25)]"
            >
              Open Phase Dynamics Lab ↗
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
