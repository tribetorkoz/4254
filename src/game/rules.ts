export type GameMode = 'range' | 'drill';
export type LightingPreset = 'warm' | 'tactical' | 'night';
export type GamePhase = 'loading' | 'title' | 'playing' | 'paused' | 'gameover';
export type OpticId = 'iron' | 'holo' | 'reddot' | 'acog' | 'lpvo';

export const OPTIC_IDS: OpticId[] = ['iron', 'holo', 'reddot', 'acog', 'lpvo'];

export function cycleOpticId(current: OpticId): OpticId {
  const idx = OPTIC_IDS.indexOf(current);
  return OPTIC_IDS[(idx + 1) % OPTIC_IDS.length];
}

export const MAG_SIZE = 30;
export const INITIAL_RESERVE = 180;
export const DRILL_DURATION_SEC = 60;

export const PLAYER_BOUNDS = {
  minX: -7.8,
  maxX: 7.8,
  minZ: -7.8,
  maxZ: -5.35,
};

export const LANE_BOUNDS = {
  minZ: -3.2,
  maxZ: 7.25,
};

export interface Spring1D {
  x: number;
  v: number;
  k: number;
  c: number;
}

export function createSpring(stiffness: number, damping: number): Spring1D {
  return { x: 0, v: 0, k: stiffness, c: damping };
}

export function stepSpring(s: Spring1D, dt: number, target = 0): number {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  const substeps = safeDt > 0.02 ? 2 : 1;
  const h = safeDt / substeps;
  for (let i = 0; i < substeps; i++) {
    const accel = -s.k * (s.x - target) - s.c * s.v;
    s.v += accel * h;
    s.x += s.v * h;
  }
  return s.x;
}

export function clampPlayerBounds(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.max(PLAYER_BOUNDS.minX, Math.min(PLAYER_BOUNDS.maxX, x)),
    z: Math.max(PLAYER_BOUNDS.minZ, Math.min(PLAYER_BOUNDS.maxZ, z)),
  };
}

export function clampLaneDistance(z: number): number {
  return Math.max(LANE_BOUNDS.minZ, Math.min(LANE_BOUNDS.maxZ, z));
}

/**
 * Calculates concentric ring score (1..10) on the 512x768 ballistic target sheet.
 * Bullseye center matches (256, 384) on canvas space (UV u=0.5, v=0.5).
 */
export function calculateRingScore(u: number, v: number): {
  points: number;
  ring: number;
  isBullseye: boolean;
  canvasX: number;
  canvasY: number;
} {
  const canvasX = u * 512;
  const canvasY = (1 - v) * 768;
  const dist = Math.hypot(canvasX - 256, canvasY - 384);

  if (dist <= 22) {
    return { points: 10, ring: 10, isBullseye: true, canvasX, canvasY };
  }
  const raw = 10 - Math.floor(dist / 26);
  if (raw <= 0) {
    return { points: 1, ring: 1, isBullseye: false, canvasX, canvasY };
  }
  return {
    points: Math.min(10, raw),
    ring: Math.min(10, raw),
    isBullseye: false,
    canvasX,
    canvasY,
  };
}

export interface ReloadOutcome {
  canReload: boolean;
  clipName: 'RELOAD1' | 'RELOAD2';
  nextAmmo: number;
  nextReserve: number;
}

export function calculateReloadResult(
  ammo: number,
  reserve: number,
  magSize = MAG_SIZE,
): ReloadOutcome {
  if (ammo >= magSize || reserve <= 0) {
    return {
      canReload: false,
      clipName: 'RELOAD1',
      nextAmmo: ammo,
      nextReserve: reserve,
    };
  }
  const isEmpty = ammo === 0;
  const loaded = Math.min(magSize - ammo, reserve);
  return {
    canReload: true,
    clipName: isEmpty ? 'RELOAD2' : 'RELOAD1',
    nextAmmo: ammo + loaded,
    nextReserve: reserve - loaded,
  };
}

export function computeWeaponSpread(
  adsAmount: number,
  moveSpeed: number,
  heat: number,
  crouching: boolean,
): number {
  const baseHip = 0.02;
  const baseAds = 0.0024;
  const base = baseHip + (baseAds - baseHip) * Math.min(1, Math.max(0, adsAmount));
  const movePenalty = Math.min(0.014, moveSpeed * 0.0035) * (1 - adsAmount * 0.68);
  const heatPenalty = Math.min(0.012, Math.max(0, heat) * 0.011);
  const crouchMult = crouching ? 0.72 : 1.0;
  return (base + movePenalty + heatPenalty) * crouchMult;
}

export function computeAccuracyPct(shots: number, hits: number): number {
  if (shots <= 0) return 0;
  return Math.min(100, Math.round((hits / shots) * 100));
}

export function getPrecisionRank(accuracyPct: number, score: number): string {
  if (score >= 250 && accuracyPct >= 80) return 'S';
  if (score >= 160 && accuracyPct >= 65) return 'A';
  if (score >= 90 && accuracyPct >= 45) return 'B';
  if (score >= 30) return 'C';
  return 'D';
}

export function speedOfSoundDelay(distanceMeters: number): number {
  return Math.min(0.35, Math.max(0, distanceMeters / 343));
}
