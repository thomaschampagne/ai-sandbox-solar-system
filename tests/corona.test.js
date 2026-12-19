/**
 * tests/corona.test.js — corona falloff invariants (pure node:test).
 *
 * MIRROR NOTE: `coronaAlpha` below mirrors the alpha expression of
 * CORONA_FRAGMENT_SHADER in js/sun.js verbatim, with the same literals.
 * The shader lives in a browser-only module (three.js import at module top),
 * so it cannot be imported under plain node — this file mirrors the math and
 * the GUARD test below greps js/sun.js to catch desynchronization.
 * If you change the GLSL falloff, change the mirror here in the same commit.
 *
 * Invariants (owner bug report 2026-12-19: "sun provides too much light with
 * multiple halos of the light that stops brutaly on screen as squares"):
 *   1. BOUNDARY-INVISIBLE — nothing of the corona may remain at (or past) the
 *      billboard quad boundary. d = 1 is the closest boundary distance (edge
 *      midpoint); corners reach sqrt(2). Any residual alpha there is clipped
 *      by the quad and reads as a hard SQUARE step on screen.
 *   2. RING PLACEMENT — the halo ring still peaks near the solar limb
 *      (d ≈ 0.40), i.e. the corona shape was not traded away.
 *   3. RIM GLOW — a meaningful glow still exists between limb and ring peak.
 *   4. GUARD — js/sun.js actually carries the envelope line the mirror uses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SUN_JS = readFileSync(new URL('../js/sun.js', import.meta.url), 'utf8');

// CORONA_LAYERS strengths, js/sun.js (keep in sync).
const STRENGTHS = [0.85, 0.62, 0.3];

// --- mirror of CORONA_FRAGMENT_SHADER (js/sun.js) --------------------------
function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function coronaAlpha(d, strength) {
  const x = (d - 0.4) / 0.34;
  const halo = Math.exp(-x * x);
  const inner = (1 - smoothstep(0.3, 0.62, d)) * 0.55;
  const env = 1 - smoothstep(0.6, 0.94, d);
  return (halo + inner) * env * strength;
}
// ---------------------------------------------------------------------------

test('corona is invisible at and beyond the quad boundary (no square clip)', () => {
  for (const strength of STRENGTHS) {
    // d = 1 is the edge midpoint (closest boundary); sqrt(2) the corner.
    for (let d = 0.95; d <= Math.SQRT2 + 1e-9; d += 0.005) {
      const a = coronaAlpha(d, strength);
      assert.ok(
        a <= 0.004,
        `layer strength ${strength}: alpha ${a.toFixed(4)} at d=${d.toFixed(3)} ` +
          'survives the discard floor at the quad boundary → visible square step',
      );
    }
  }
});

test('corona ring still peaks in the limb-hugging zone (d ≈ 0.35)', () => {
  for (const strength of STRENGTHS) {
    let bestD = 0;
    let bestA = -1;
    for (let d = 0; d <= 1; d += 0.005) {
      const a = coronaAlpha(d, strength);
      if (a > bestA) { bestA = a; bestD = d; }
    }
    // halo ring (d≈0.40) and inner fill (rising below d≈0.62) composite to a
    // peak ≈0.35; the window keeps it in the limb zone, away from center/edge.
    assert.ok(
      bestD >= 0.28 && bestD <= 0.48,
      `ring peak drifted to d=${bestD.toFixed(3)} (expected ≈ 0.35, window 0.28–0.48)`,
    );
  }
});

test('rim glow between limb and ring peak is still present', () => {
  for (const strength of STRENGTHS) {
    assert.ok(coronaAlpha(0.5, strength) >= 0.15, `rim glow vanished at strength ${strength}`);
  }
});

test('guard: js/sun.js carries the envelope line this mirror uses', () => {
  assert.match(
    SUN_JS,
    /1\.0 - smoothstep\(0\.60, 0\.94, d\)/,
    'CORONA_FRAGMENT_SHADER lost the radial envelope — mirror in this file is stale or the ' +
      'square-clip fix was reverted',
  );
});