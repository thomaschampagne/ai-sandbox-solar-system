import test from 'node:test';
import assert from 'node:assert/strict';
import { orbitPosition, orbitLinePoints, beltPlacement, easeInOutCubic, createSimClock, temperatureToRGB } from '../js/sim.js';

const flat = { orbit: { distance: 10, periodDays: 100, inclinationDeg: 0, phase0: 0 } };

test('orbit: t=0 at (d,0,0); full period returns to start', () => {
  const out = {};
  orbitPosition(flat, 0, out);
  assert.ok(Math.abs(out.x - 10) < 1e-9 && Math.abs(out.y) < 1e-9 && Math.abs(out.z) < 1e-9);
  orbitPosition(flat, 100, out);
  assert.ok(Math.abs(out.x - 10) < 1e-9 && Math.abs(out.z) < 1e-9);
});

test('orbit: 90° inclination lifts y to full distance at quarter period', () => {
  const inc = { orbit: { distance: 10, periodDays: 100, inclinationDeg: 90, phase0: 0 } };
  const out = {};
  orbitPosition(inc, 25, out); // a = π/2 → z0 = 10
  assert.ok(Math.abs(Math.abs(out.y) - 10) < 1e-9);
  assert.ok(Math.abs(out.z) < 1e-9);
  assert.ok(Math.abs(out.x) < 1e-9);
});

test('orbitLinePoints loops and matches orbitPosition', () => {
  const pts = orbitLinePoints(flat, 64);
  assert.equal(pts.length, 64 * 3);
  const out = {}; orbitPosition(flat, 0, out);
  assert.ok(Math.abs(pts[0] - out.x) < 1e-9 && Math.abs(pts[2] - out.z) < 1e-9);
  assert.ok(Math.abs(pts[(64 - 1) * 3] - pts[0]) < 0.6); // chord of one segment
});

test('belt: deterministic, bounded, correct count', () => {
  const a = beltPlacement(500, 7), b = beltPlacement(500, 7), c = beltPlacement(500, 8);
  assert.equal(a.length, 500);
  assert.deepEqual(a[0], b[0]);
  assert.notDeepEqual(a[0], c[0]);
  for (const p of a) {
    assert.ok(p.radius >= 41.9 && p.radius <= 48.1);
    assert.ok(Math.abs(p.y) <= 0.5);
    assert.ok(p.scale >= 0.02 && p.scale <= 0.09);
  }
});

test('easing endpoints and monotonicity', () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  assert.equal(easeInOutCubic(-1), 0);
  assert.equal(easeInOutCubic(2), 1);
  let prev = -1;
  for (let t = 0; t <= 1.0001; t += 0.05) { const v = easeInOutCubic(t); assert.ok(v >= prev); prev = v; }
});

test('clock: normal ticks, huge gaps clamped, reset', () => {
  let t = 0;
  const clock = createSimClock({ now: () => t });
  t += 16; const d1 = clock.tick();
  assert.ok(Math.abs(d1 - 0.5 * 0.016) < 1e-9);
  t += 3 * 3600 * 1000; const d2 = clock.tick(); // 3 h gap
  assert.ok(d2 <= 0.1 * 0.5 + 1e-9, `clamped, got ${d2}`);
  clock.reset();
  const d3 = clock.tick();
  assert.ok(d3 >= 0 && d3 <= 0.05);
});

test('temperatureToRGB: hot is bluer than cool, channels in range', () => {
  const hot = temperatureToRGB(20000), cool = temperatureToRGB(3000);
  assert.ok(hot[2] > hot[0]);
  assert.ok(cool[0] > cool[2]);
  for (const c of [...hot, ...cool]) assert.ok(c >= 0 && c <= 1);
});
