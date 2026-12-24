import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BW_TRACKING_FLOOR, bwTracking } from './tracking';

const near = (actual: number, expected: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= 0.001 + 1e-9, `${label}: expected ${expected}, got ${actual}`);

test('bwTracking matches the documented spot values', () => {
  const spots: [size: number, weight: number, em: number][] = [
    [16, 400, -0.007], [16, 700, -0.004], [16, 900, -0.002],
    [24, 400, -0.014], [24, 600, -0.01], [24, 700, -0.008],
    [36, 400, -0.016], [36, 600, -0.011], [36, 650, -0.01], [36, 700, -0.009], [36, 900, -0.004],
  ];
  for (const weight of [100, 400, 600, 700, 900]) spots.push([10, weight, 0.01]);
  for (const size of [60, 72, 84]) spots.push([size, 400, -0.016], [size, 600, -0.011], [size, 900, -0.004]);
  for (const [size, weight, em] of spots) near(bwTracking(size, weight), em, `${size}px/${weight}`);
});

test('bwTracking defaults to weight 400 and never tracks past the floor', () => {
  assert.equal(bwTracking(36), bwTracking(36, 400));
  for (let size = 8; size <= 240; size++) {
    for (let weight = 100; weight <= 900; weight += 50) {
      assert.ok(bwTracking(size, weight) >= BW_TRACKING_FLOOR, `${size}px/${weight}`);
    }
  }
});

test('bwTracking eases with weight and tightens with size', () => {
  for (let size = 14; size <= 240; size++) {
    for (let weight = 100; weight < 900; weight += 50) {
      assert.ok(bwTracking(size, weight + 50) >= bwTracking(size, weight), `weight ${weight} at ${size}px`);
    }
  }
  for (let weight = 100; weight <= 900; weight += 50) {
    for (let size = 14; size < 240; size++) {
      assert.ok(bwTracking(size + 1, weight) <= bwTracking(size, weight), `size ${size} at ${weight}`);
    }
  }
});

test('bwTracking is never negative at 12px and below and avoids -0', () => {
  for (let size = 6; size <= 12; size += 0.5) {
    for (let weight = 100; weight <= 900; weight += 100) assert.ok(bwTracking(size, weight) >= 0, `${size}px/${weight}`);
  }
  assert.equal(bwTracking(13), 0);
  assert.ok(!Object.is(bwTracking(13), -0));
});

test('bwTracking handles non-finite and negative boundary inputs without NaN or Infinity', () => {
  assert.equal(bwTracking(Number.NaN, 400), 0);
  assert.equal(bwTracking(Number.POSITIVE_INFINITY, 400), 0);
  assert.equal(bwTracking(Number.NEGATIVE_INFINITY, 400), 0);
  assert.equal(bwTracking(24, Number.NaN), bwTracking(24, 400));
  assert.equal(bwTracking(24, Number.POSITIVE_INFINITY), bwTracking(24, 400));
  const clamped = bwTracking(-5000, 400);
  assert.ok(Number.isFinite(clamped) && clamped === bwTracking(0, 400));
});
