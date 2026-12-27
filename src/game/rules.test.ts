import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRingScore,
  calculateReloadResult,
  computeWeaponSpread,
  clampLaneDistance,
  clampPlayerBounds,
  createSpring,
  stepSpring,
  computeAccuracyPct,
  getPrecisionRank,
  speedOfSoundDelay,
} from './rules';

test('bullseye UV center awards 10 points', () => {
  const res = calculateRingScore(0.5, 0.5);
  assert.equal(res.points, 10);
  assert.equal(res.isBullseye, true);
  assert.equal(Math.round(res.canvasX), 256);
  assert.equal(Math.round(res.canvasY), 384);
});

test('outer edge hit clamps cleanly to minimum 1 point', () => {
  const res = calculateRingScore(0.05, 0.05);
  assert.equal(res.points, 1);
  assert.equal(res.isBullseye, false);
});

test('reload distinguishes tactical (RELOAD1) and empty (RELOAD2)', () => {
  const tac = calculateReloadResult(12, 60);
  assert.equal(tac.canReload, true);
  assert.equal(tac.clipName, 'RELOAD1');
  assert.equal(tac.nextAmmo, 30);
  assert.equal(tac.nextReserve, 42);

  const empty = calculateReloadResult(0, 15);
  assert.equal(empty.canReload, true);
  assert.equal(empty.clipName, 'RELOAD2');
  assert.equal(empty.nextAmmo, 15);
  assert.equal(empty.nextReserve, 0);

  assert.equal(calculateReloadResult(30, 90).canReload, false);
  assert.equal(calculateReloadResult(5, 0).canReload, false);
});

test('weapon spread tightens during ADS and crouching and increases with heat', () => {
  const hip = computeWeaponSpread(0, 0, 0, false);
  const ads = computeWeaponSpread(1, 0, 0, false);
  const crouchAds = computeWeaponSpread(1, 0, 0, true);
  const hotRun = computeWeaponSpread(0, 3.4, 1.0, false);

  assert.ok(ads < hip, 'ADS must be tighter than hip fire');
  assert.ok(crouchAds < ads, 'Crouch ADS must be tighter than standing ADS');
  assert.ok(hotRun > hip, 'Moving + hot barrel must widen spread');
});

test('spring physics decays smoothly without exploding on large dt', () => {
  const s = createSpring(170, 18);
  s.v = 1.2;
  for (let i = 0; i < 60; i++) {
    stepSpring(s, 0.016);
  }
  assert.ok(Math.abs(s.x) < 0.05, 'Spring should settle near zero');
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.v));
});

test('player and target rail bounds clamp properly', () => {
  const p = clampPlayerBounds(50, -99);
  assert.equal(p.x, 7.8);
  assert.equal(p.z, -7.8);
  assert.equal(clampLaneDistance(20), 7.25);
  assert.equal(clampLaneDistance(-20), -3.2);
});

test('accuracy percentage, rank, and acoustic delay work accurately', () => {
  assert.equal(computeAccuracyPct(0, 0), 0);
  assert.equal(computeAccuracyPct(10, 8), 80);
  assert.equal(getPrecisionRank(85, 280), 'S');
  assert.equal(getPrecisionRank(20, 10), 'D');
  assert.ok(Math.abs(speedOfSoundDelay(34.3) - 0.1) < 0.001);
});
