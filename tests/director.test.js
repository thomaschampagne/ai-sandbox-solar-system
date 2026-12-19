// tests/director.test.js — unit tests for the pure attract-tour director (T9).
//
// Harness: a deterministic fake body table (static positions), a fake camera
// fed through setCameraPosition each frame, an onEvent recorder, and a small
// idleSeconds (0.05) so idle-resume is testable in a handful of frames.
// `step()` mirrors the contract main.js wires: feed camera → update(dt,
// hadInput) → apply desiredCamera only when shouldApply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHOTS, createDirector } from '../js/director.js';
import { easeInOutCubic } from '../js/sim.js';
import { BODIES } from '../js/data.js';

// Fixed pseudo-positions per body name (deterministic, static — anchor
// tracking rides on the travel lerp, not on body motion, in these tests).
const BODY_TABLE = {
  sun: { x: 0, y: 0, z: 0 },
  mercury: { x: 16, y: 0, z: 0 },
  venus: { x: 0, y: 0, z: 22 },
  earth: { x: -28, y: 0, z: 0 },
  mars: { x: 0, y: 0, z: -36 },
  jupiter: { x: 58, y: 0, z: 0 },
  saturn: { x: -50, y: 0, z: 58 },
  uranus: { x: 0, y: 0, z: -92 },
  neptune: { x: 92, y: 0, z: 0 },
  moon: { x: -28, y: 0, z: 2.2 },
};

function makeHarness() {
  const events = [];
  const cam = { x: 0, y: 45, z: 120 }; // scene.js boot camera position
  const director = createDirector({
    getBodyPosition(name, out) {
      const p = Object.hasOwn(BODY_TABLE, name) ? BODY_TABLE[name] : null;
      if (!p) throw new Error(`Unknown body: ${name}`);
      out.x = p.x; out.y = p.y; out.z = p.z;
      return out;
    },
    idleSeconds: 0.05,
    onEvent: (type, payload) => events.push({ type, payload }),
  });
  return { director, events, cam };
}

// One simulated frame with main.js's exact wiring contract.
function step(director, cam, dt, hadInput = false) {
  director.setCameraPosition(cam);
  const apply = director.update(dt, hadInput);
  if (apply) {
    const pos = { x: 0, y: 0, z: 0 };
    const tgt = { x: 0, y: 0, z: 0 };
    director.desiredCamera(pos, tgt);
    cam.x = pos.x; cam.y = pos.y; cam.z = pos.z;
  }
  return apply;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('boots into intro tour and fires shot events in SHOTS order', () => {
  const { director, events, cam } = makeHarness();
  assert.equal(director.mode, 'intro');
  // Boot starts shot 0 immediately: the first event is SHOTS[0].
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'shot');
  assert.equal(events[0].payload, SHOTS[0]);
  // The first update starts the tour proper.
  step(director, cam, 0.016);
  assert.equal(director.mode, 'tour');
  // Drive past shot 0's travel (4 s) + dwell (8 s) = 12 s.
  for (let i = 0; i < 900; i += 1) step(director, cam, 0.016); // 14.4 s
  assert.ok(events.length >= 2, `expected a second shot event, got ${events.length}`);
  assert.equal(events[1].payload, SHOTS[1]);
  // Everything recorded so far is exactly the SHOTS prefix, in order.
  assert.deepEqual(
    events.map((e) => e.payload.id),
    SHOTS.slice(0, events.length).map((s) => s.id),
  );
});

test('the tour loops: the first shot recurs after the last', () => {
  const { director, events, cam } = makeHarness();
  // Full loop = Σ(travel + dwell) over all 12 shots (≈175 s); drive past it.
  const tourSeconds = SHOTS.reduce((sum, s) => sum + s.travel + s.dwell, 0);
  const frames = Math.ceil(tourSeconds / 0.016) + 10;
  for (let i = 0; i < frames; i += 1) step(director, cam, 0.016);
  // Boot event + one per shot boundary, ending with the wrap to shot 0.
  assert.deepEqual(
    events.map((e) => e.payload.id),
    SHOTS.map((s) => s.id).concat(SHOTS[0].id),
  );
});

test('takeover has no snap', () => {
  const { director, cam } = makeHarness();
  for (let i = 0; i < 100; i += 1) step(director, cam, 0.016); // 1.6 s into shot 0
  assert.equal(director.mode, 'tour');
  const before = { x: cam.x, y: cam.y, z: cam.z };
  // Raw input during the tour: takeover frame applies nothing.
  director.setCameraPosition(cam);
  const apply = director.update(0.016, true);
  assert.equal(apply, false);
  assert.equal(director.mode, 'free');
  assert.equal(director.state.justTookOver, true);
  assert.deepEqual({ x: cam.x, y: cam.y, z: cam.z }, before); // camera kept
  // The next plain update applies again, and justTookOver clears.
  const apply2 = step(director, cam, 0.016, false);
  assert.equal(apply2, true);
  assert.equal(director.state.justTookOver, false);
});

test('idle resumes the tour at the shot whose anchor is nearest', () => {
  const { director, events, cam } = makeHarness();
  // Park the camera exactly on the Venus anchor: venusPos + [2.2, 0.6, 2.6]
  // = (2.2, 0.6, 24.6). Every other anchor is strictly farther (sun ≈ 18.8,
  // mercury ≈ 27.5, earth ≈ 34.1, belt ≈ 46.0, …).
  cam.x = 2.2; cam.y = 0.6; cam.z = 24.6;
  director.setCameraPosition(cam);
  director.update(0.016, true); // takeover
  assert.equal(director.mode, 'free');
  const eventsBefore = events.length;
  // 4 × 0.02 s = 0.08 s > idleSeconds (0.05) → the tour resumes.
  for (let i = 0; i < 4; i += 1) step(director, cam, 0.02, false);
  assert.equal(director.mode, 'tour');
  assert.equal(director.state.shotIndex, 3); // 'venus'
  assert.equal(events.length, eventsBefore + 1);
  assert.equal(events[events.length - 1].payload.id, 'venus');
});

test('flyTo eases to radius×6 and arrives free with focus retained', () => {
  const { director, cam } = makeHarness();
  for (let i = 0; i < 50; i += 1) step(director, cam, 0.016); // mid-tour
  // Direction the flight must preserve: body → camera, normalized.
  const body = BODY_TABLE.saturn;
  const dx = cam.x - body.x, dy = cam.y - body.y, dz = cam.z - body.z;
  const len = Math.hypot(dx, dy, dz);
  const dirBefore = { x: dx / len, y: dy / len, z: dz / len };
  director.flyTo('saturn');
  assert.equal(director.mode, 'flyto');
  assert.equal(director.state.focus, 'saturn');
  // Advance updates until arrival. Arrival requires ≥ SCALE.flySeconds (2 s)
  // of flight — phaseT only reaches 2 s after ≥ 125 frames of 0.016 s — and
  // we stop on the arrival frame: the harness idleSeconds (0.05) would
  // otherwise resume the tour a few frames later.
  let flightFrames = 0;
  while (director.mode === 'flyto' && flightFrames < 300) {
    step(director, cam, 0.016);
    flightFrames += 1;
  }
  assert.ok(flightFrames >= 125, `flight ended early (${flightFrames} frames)`);
  assert.equal(director.mode, 'free');
  assert.equal(director.state.focus, 'saturn');
  const pos = { x: 0, y: 0, z: 0 };
  const tgt = { x: 0, y: 0, z: 0 };
  director.desiredCamera(pos, tgt);
  // Target sits on the body; camera holds at radius×6 along the preserved
  // direction (saturn radius 3 → 18 units, ±10%).
  assert.ok(dist(tgt, body) < 1e-6, `target should sit on the body, got ${dist(tgt, body)}`);
  const want = BODIES.saturn.radius * 6;
  const d = dist(pos, body);
  assert.ok(Math.abs(d - want) <= want * 0.1, `distance ${d} vs ${want}`);
  const px = pos.x - body.x, py = pos.y - body.y, pz = pos.z - body.z;
  const plen = Math.hypot(px, py, pz);
  const dot = (px / plen) * dirBefore.x + (py / plen) * dirBefore.y + (pz / plen) * dirBefore.z;
  assert.ok(dot > 0.999, `arrival direction drifted from the entry direction (dot ${dot})`);
});

test('travel eases monotonically from entry to anchor with no jumps', () => {
  const { director, cam } = makeHarness();
  // Shot 0: travel 4 s from the entry (0,45,120) to the anchor (0,55,120).
  const dt = 0.016;
  const anchor = { x: 0, y: 55, z: 120 };
  const goal = { x: 0, y: 0, z: 0 };
  const tgt = { x: 0, y: 0, z: 0 };
  const samples = [];
  for (let i = 0; i < 260; i += 1) { // 4.16 s: past the 4 s travel into dwell
    step(director, cam, dt);
    director.desiredCamera(goal, tgt);
    samples.push({ x: goal.x, y: goal.y, z: goal.z });
  }
  assert.ok(samples.length >= 20);
  // Monotonic interpolation: distance to the anchor never increases.
  let prevDist = Infinity;
  for (const s of samples) {
    const d = dist(s, anchor);
    assert.ok(d <= prevDist + 1e-9, `distance to anchor increased (${d} > ${prevDist})`);
    prevDist = d;
  }
  // No jumps: every per-frame step stays within 2× the largest step the
  // easing can produce per frame (max |ease'| × pathLen/travel × dt). A
  // teleport-class bug blows this ceiling by orders of magnitude.
  const eps = 1e-4;
  let maxSlope = 0;
  for (let x = 0; x < 1; x += eps) {
    maxSlope = Math.max(maxSlope, (easeInOutCubic(x + eps) - easeInOutCubic(x)) / eps);
  }
  const pathLen = dist({ x: 0, y: 45, z: 120 }, anchor); // 10
  const refMaxStep = maxSlope * (pathLen / SHOTS[0].travel) * dt; // ≈ 0.12
  let maxStep = 0;
  for (let i = 1; i < samples.length; i += 1) maxStep = Math.max(maxStep, dist(samples[i], samples[i - 1]));
  assert.ok(maxStep <= 2 * refMaxStep + 1e-9, `step ${maxStep} exceeds 2× the easing max ${refMaxStep}`);
});
