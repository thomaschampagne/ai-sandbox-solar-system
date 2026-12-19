/**
 * js/sim.js — pure simulation math: orbits, belt, easing, clock, colors.
 *
 * Purity contract: no three.js import, no DOM access, no side effects —
 * plain `node --test` imports this module directly. The render tasks and
 * the camera director (T7/T8) consume these helpers; the Moon's orbital
 * distance is relative to its parent, and the caller composes it (T7).
 */

import { SCALE } from './data.js';

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Deterministic PRNG — mulberry32
// ---------------------------------------------------------------------------

/** mulberry32: fast 32-bit seeded PRNG; returns () => [0, 1). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Orbits
// ---------------------------------------------------------------------------

/**
 * Position of a body on its orbit at `simDays` (simulation Earth-days).
 *
 * Angle a = 2π·simDays/periodDays + phase0; in-plane point (d·cos a, 0,
 * d·sin a); then inclination about the X axis: i = inclinationDeg·π/180,
 * y = −z₀·sin i, z = z₀·cos i with z₀ = d·sin a, x = d·cos a.
 *
 * Writes {x, y, z} into `out` and returns it (no per-frame allocation).
 */
export function orbitPosition(body, simDays, out) {
  const { distance: d, periodDays, inclinationDeg, phase0 } = body.orbit;
  const a = (TAU * simDays) / periodDays + phase0;
  const x = d * Math.cos(a);
  const z0 = d * Math.sin(a);
  const i = (inclinationDeg * Math.PI) / 180;
  out.x = x;
  out.y = -z0 * Math.sin(i);
  out.z = z0 * Math.cos(i);
  return out;
}

/**
 * Flat Float64Array of XYZ triples over one full orbit (open loop: the last
 * point sits one segment short of the first, so a LineLoop closes it).
 * Reuses orbitPosition so the line can never drift from the bodies.
 */
export function orbitLinePoints(body, segments = 128) {
  const { periodDays } = body.orbit;
  const pts = new Float64Array(segments * 3);
  const tmp = {};
  for (let k = 0; k < segments; k++) {
    orbitPosition(body, (periodDays * k) / segments, tmp);
    pts[k * 3] = tmp.x;
    pts[k * 3 + 1] = tmp.y;
    pts[k * 3 + 2] = tmp.z;
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Asteroid belt
// ---------------------------------------------------------------------------

/**
 * Deterministic belt particle placements: {radius, angle, y, scale, rot}.
 * Radius spans SCALE.belt.inner..outer; y is a thin disc ±0.5; scale and
 * rotation are random per particle. Same seed ⇒ identical layout.
 */
export function beltPlacement(count, seed) {
  const rand = mulberry32(seed);
  const { inner, outer } = SCALE.belt;
  const items = new Array(count);
  for (let k = 0; k < count; k++) {
    items[k] = {
      radius: inner + rand() * (outer - inner),
      angle: rand() * TAU,
      y: rand() - 0.5,
      scale: 0.02 + rand() * 0.07,
      rot: rand() * TAU,
    };
  }
  return items;
}

// ---------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------

/** Cubic ease-in-out, input clamped to [0,1]: f(0)=0, f(0.5)=0.5, f(1)=1. */
export function easeInOutCubic(t) {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// ---------------------------------------------------------------------------
// Simulation clock
// ---------------------------------------------------------------------------

/**
 * Wall-clock → simulation-time bridge. tick() returns the simulation
 * Earth-days elapsed since the previous tick; raw deltas are clamped to
 * SCALE.maxDtSeconds so a hidden tab (minutes/hours) can never cause a
 * sim-time jump on resume. lastMs is initialised at creation and re-armed
 * by reset(), so the first delta after either is ~0.
 */
export function createSimClock({ now }) {
  let lastMs = now();
  return {
    tick() {
      const currentMs = now();
      const rawDt = (currentMs - lastMs) / 1000;
      lastMs = currentMs;
      const dt = Math.min(Math.max(rawDt, 0), SCALE.maxDtSeconds);
      return dt * SCALE.timeScaleDaysPerSecond;
    },
    reset() {
      lastMs = now();
    },
  };
}

// ---------------------------------------------------------------------------
// Color
// ---------------------------------------------------------------------------

/**
 * Blackbody color for a star's surface temperature (Kelvin) → [r, g, b],
 * each 0..1. Neil Bartlett's standard curve-fit approximation.
 */
export function temperatureToRGB(kelvin) {
  const t = Math.max(kelvin, 1) / 100;
  let r, g, b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const to01 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v) / 255;
  return [to01(r), to01(g), to01(b)];
}
