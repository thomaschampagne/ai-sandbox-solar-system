/**
 * js/director.js — the attract-tour camera director: a 12-shot looping tour,
 * user takeover with no snap, idle resume at the nearest shot, and eased
 * fly-to with body tracking.
 *
 * Purity contract: no three.js import, no DOM access — plain {x,y,z} math
 * only. js/main.js adapts to THREE.Vector3 via .copy() (which accepts any
 * {x,y,z}). update()/desiredCamera() are allocation-free: every vector is an
 * internal scratch object or a caller-provided out-param.
 *
 * Data consumed from js/data.js: SCALE.flySeconds / SCALE.idleSeconds, and
 * BODIES[name].radius for the fly-to arrival distance (radius × 6) — the
 * radius lives in the data module, so the pure way for the director to reach
 * it is to import it (no injection point exists in the brief's signature).
 */

import { SCALE, BODIES } from './data.js';
import { easeInOutCubic } from './sim.js';

// ---------------------------------------------------------------------------
// The tour — 12 shots in order (T9 brief pins every value)
// ---------------------------------------------------------------------------

/**
 * Shot table. Body shots carry `cam.offset` (anchor = bodyPos + offset,
 * tracking the body's motion); null-body shots carry a fixed `cam.pos` +
 * `cam.target`. `drift` (rad/s) slowly orbits the camera around the body
 * during the dwell phase. `card` flags title-card shots (T10 consumes it via
 * onEvent('shot', shot)).
 */
export const SHOTS = [
  { id: 'establishing', body: null, dwell: 8, travel: 4,
    cam: { pos: [0, 55, 120], target: [0, 0, 0] }, card: false },
  { id: 'sun', body: 'sun', dwell: 10, travel: 4,
    cam: { offset: [16, 3, 12] }, card: true },
  { id: 'mercury', body: 'mercury', dwell: 8, travel: 3,
    cam: { offset: [1.2, 0.4, 1.6] }, card: true },
  { id: 'venus', body: 'venus', dwell: 10, travel: 3,
    cam: { offset: [2.2, 0.6, 2.6] }, card: true },
  { id: 'earth', body: 'earth', dwell: 14, travel: 4,
    cam: { offset: [3.2, 0.8, 3.8] }, card: true },
  { id: 'mars', body: 'mars', dwell: 9, travel: 3,
    cam: { offset: [1.6, 0.5, 2.0] }, card: true },
  { id: 'belt', body: null, dwell: 8, travel: 4,
    cam: { pos: [45, 3, 8], target: [45, 0, 0] }, card: false },
  { id: 'jupiter', body: 'jupiter', dwell: 12, travel: 4,
    cam: { offset: [9, 2, 10] }, card: true },
  { id: 'saturn', body: 'saturn', dwell: 20, travel: 5,
    cam: { offset: [10, 4, 12] }, card: true, drift: 0.05 },
  { id: 'uranus', body: 'uranus', dwell: 9, travel: 4,
    cam: { offset: [5, 1.5, 6] }, card: true },
  { id: 'neptune', body: 'neptune', dwell: 9, travel: 4,
    cam: { offset: [5, 1.5, 6] }, card: true },
  { id: 'wide', body: null, dwell: 10, travel: 6,
    cam: { pos: [0, 90, 220], target: [0, 0, 0] }, card: false },
];

/** Fly-to arrival distance factor: the camera parks at radius × 6. */
const FLY_DISTANCE_FACTOR = 6;

// ---------------------------------------------------------------------------
// createDirector
// ---------------------------------------------------------------------------

/**
 * @param {{getBodyPosition(name: string, out: {x:number,y:number,z:number}): {x:number,y:number,z:number},
 *          getCameraPosition?(out: {x:number,y:number,z:number}): {x:number,y:number,z:number},
 *          idleSeconds?: number,
 *          onEvent?(type: string, payload: unknown): void}} opts
 *   `getBodyPosition` must resolve every name referenced by SHOTS (planets,
 *   'moon' composed with Earth, 'sun' at the world origin — main.js wires
 *   bodies.getPosition through a scratch Vector3). The current camera
 *   position is fed by main.js every frame via setCameraPosition() (the
 *   optional getCameraPosition getter is honoured as an alternative feed).
 * @returns {{update(dtSeconds: number, hadInput: boolean): boolean,
 *            desiredCamera(outPos: {x:number,y:number,z:number}, outTarget: {x:number,y:number,z:number}): void,
 *            state: {mode: string, shotIndex: number, phase: string, phaseT: number,
 *                    idleTimer: number, focus: string|null, justTookOver: boolean},
 *            setCameraPosition(v: {x:number,y:number,z:number}): void,
 *            flyTo(name: string): void,
 *            setFocus(name: string|null): void,
 *            mode: string}}
 */
export function createDirector({ getBodyPosition, getCameraPosition, idleSeconds = SCALE.idleSeconds, onEvent }) {
  // --- live state (main.js reads it every frame) -----------------------------
  const state = {
    mode: 'intro',      // 'intro' | 'tour' | 'free' | 'flyto'
    shotIndex: 0,
    phase: 'travel',    // 'travel' | 'dwell'
    phaseT: 0,          // seconds elapsed in the current phase
    idleTimer: 0,       // seconds since the last input (free mode only)
    focus: null,        // tracked body name (fly-to / setFocus)
    justTookOver: false, // set only on the takeover update
  };

  // --- camera feed ------------------------------------------------------------
  // setCameraPosition stores the live vec3like reference (main passes
  // camera.position); reads happen lazily, so the feed is always current.
  let camRef = null;
  const hasFeed = () => camRef !== null || typeof getCameraPosition === 'function';

  function readCamPos(out) {
    if (typeof getCameraPosition === 'function') return getCameraPosition(out);
    if (camRef !== null) { out.x = camRef.x; out.y = camRef.y; out.z = camRef.z; return out; }
    out.x = 0; out.y = 0; out.z = 0;
    return out;
  }

  // --- scratch (the allocation-free hot paths) --------------------------------
  const goalPos = { x: 0, y: 0, z: 0 };
  const goalTarget = { x: 0, y: 0, z: 0 };
  const lastTarget = { x: 0, y: 0, z: 0 };     // last aim target written
  const entry = { x: 0, y: 0, z: 0 };          // shot-entry camera position
  const entryTarget = { x: 0, y: 0, z: 0 };    // shot-entry lookAt target
  const anchor = { x: 0, y: 0, z: 0 };         // current shot anchor
  const bodyScratch = { x: 0, y: 0, z: 0 };
  const camScratch = { x: 0, y: 0, z: 0 };
  const flyStart = { x: 0, y: 0, z: 0 };       // fly-to entry camera position
  const flyDir = { x: 0, y: 0, z: 0 };         // preserved body→camera direction
  const flyEnd = { x: 0, y: 0, z: 0 };         // fly-to arrival point (recomputed)
  const prevFocusBody = { x: 0, y: 0, z: 0 };  // body position when tracking baselined
  let flyTarget = null;                        // body name the flight aims at
  let flyRadius = 0;
  let entryPending = false;                    // capture the entry once a feed exists

  // --- shot lifecycle ----------------------------------------------------------
  function captureEntry() {
    if (!entryPending || !hasFeed()) return;
    readCamPos(entry);
    entryTarget.x = lastTarget.x; entryTarget.y = lastTarget.y; entryTarget.z = lastTarget.z;
    entryPending = false;
  }

  function beginShot(index) {
    state.shotIndex = index;
    state.phase = 'travel';
    state.phaseT = 0;
    entryPending = true;
    if (onEvent) onEvent('shot', SHOTS[index]);
  }

  // Baseline the free-mode tracking delta from the current body position, so
  // the next frame's δ (and thus the camera translation) is ~0.
  function baselineTracking() {
    if (state.focus !== null) getBodyPosition(state.focus, prevFocusBody);
  }

  // --- takeover -------------------------------------------------------------------
  // Raw pointer input (main.js listens; OrbitControls is disabled during the
  // tour and fires nothing). The takeover frame applies nothing — main keeps
  // the current camera, so there is no snap. Focus is retained (explicit for
  // fly-to takeover; the tour never sets it).
  function takeover() {
    state.mode = 'free';
    state.idleTimer = 0;
    state.justTookOver = true;
    baselineTracking();
  }

  // --- goal computation -----------------------------------------------------------
  function computeTourGoal(shot) {
    let tx, ty, tz; // where the shot looks
    if (shot.body !== null) {
      getBodyPosition(shot.body, bodyScratch);
      const off = shot.cam.offset;
      // Travel anchor: bodyPos + offset (tracks body motion meanwhile).
      anchor.x = bodyScratch.x + off[0];
      anchor.y = bodyScratch.y + off[1];
      anchor.z = bodyScratch.z + off[2];
      tx = bodyScratch.x; ty = bodyScratch.y; tz = bodyScratch.z;
      if (state.phase === 'dwell' && shot.drift !== undefined) {
        // Slow orbit around the body: rotate the offset about world +Y.
        const theta = shot.drift * state.phaseT;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        anchor.x = bodyScratch.x + off[0] * cos + off[2] * sin;
        anchor.z = bodyScratch.z - off[0] * sin + off[2] * cos;
      }
    } else {
      anchor.x = shot.cam.pos[0]; anchor.y = shot.cam.pos[1]; anchor.z = shot.cam.pos[2];
      tx = shot.cam.target[0]; ty = shot.cam.target[1]; tz = shot.cam.target[2];
    }

    if (state.phase === 'travel') {
      // Ease entry → anchor over `travel` seconds; the anchor keeps tracking.
      const t = easeInOutCubic(state.phaseT / shot.travel);
      goalPos.x = entry.x + (anchor.x - entry.x) * t;
      goalPos.y = entry.y + (anchor.y - entry.y) * t;
      goalPos.z = entry.z + (anchor.z - entry.z) * t;
      goalTarget.x = entryTarget.x + (tx - entryTarget.x) * t;
      goalTarget.y = entryTarget.y + (ty - entryTarget.y) * t;
      goalTarget.z = entryTarget.z + (tz - entryTarget.z) * t;
    } else {
      goalPos.x = anchor.x; goalPos.y = anchor.y; goalPos.z = anchor.z;
      goalTarget.x = tx; goalTarget.y = ty; goalTarget.z = tz;
    }
  }

  function computeFlyGoal() {
    getBodyPosition(flyTarget, bodyScratch);
    const t = easeInOutCubic(state.phaseT / SCALE.flySeconds);
    const dist = flyRadius * FLY_DISTANCE_FACTOR;
    flyEnd.x = bodyScratch.x + flyDir.x * dist;
    flyEnd.y = bodyScratch.y + flyDir.y * dist;
    flyEnd.z = bodyScratch.z + flyDir.z * dist;
    goalPos.x = flyStart.x + (flyEnd.x - flyStart.x) * t;
    goalPos.y = flyStart.y + (flyEnd.y - flyStart.y) * t;
    goalPos.z = flyStart.z + (flyEnd.z - flyStart.z) * t;
    goalTarget.x = entryTarget.x + (bodyScratch.x - entryTarget.x) * t;
    goalTarget.y = entryTarget.y + (bodyScratch.y - entryTarget.y) * t;
    goalTarget.z = entryTarget.z + (bodyScratch.z - entryTarget.z) * t;
  }

  function computeFreeGoal() {
    readCamPos(camScratch);
    if (state.focus !== null) {
      // Tracking: translate the camera by the body's per-frame delta, so the
      // user's orbit around the body (OrbitControls) is preserved while the
      // body's motion is followed.
      getBodyPosition(state.focus, bodyScratch);
      goalPos.x = camScratch.x + (bodyScratch.x - prevFocusBody.x);
      goalPos.y = camScratch.y + (bodyScratch.y - prevFocusBody.y);
      goalPos.z = camScratch.z + (bodyScratch.z - prevFocusBody.z);
      goalTarget.x = bodyScratch.x; goalTarget.y = bodyScratch.y; goalTarget.z = bodyScratch.z;
      prevFocusBody.x = bodyScratch.x; prevFocusBody.y = bodyScratch.y; prevFocusBody.z = bodyScratch.z;
    } else {
      // No focus: the director owns nothing — hold the camera where it is and
      // keep looking at the last framed target (applying this goal is a no-op).
      goalPos.x = camScratch.x; goalPos.y = camScratch.y; goalPos.z = camScratch.z;
      goalTarget.x = lastTarget.x; goalTarget.y = lastTarget.y; goalTarget.z = lastTarget.z;
    }
  }

  // --- idle resume ------------------------------------------------------------------
  function resumeTour() {
    // Nearest shot: argmin over shots of distance(current camera pos, the
    // shot's anchor at the current time).
    readCamPos(camScratch);
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < SHOTS.length; i += 1) {
      const shot = SHOTS[i];
      let ax, ay, az;
      if (shot.body !== null) {
        getBodyPosition(shot.body, bodyScratch);
        ax = bodyScratch.x + shot.cam.offset[0];
        ay = bodyScratch.y + shot.cam.offset[1];
        az = bodyScratch.z + shot.cam.offset[2];
      } else {
        ax = shot.cam.pos[0]; ay = shot.cam.pos[1]; az = shot.cam.pos[2];
      }
      const dx = camScratch.x - ax, dy = camScratch.y - ay, dz = camScratch.z - az;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestDist) { bestDist = d2; best = i; }
    }
    state.mode = 'tour';
    state.idleTimer = 0;
    beginShot(best);
    captureEntry(); // the feed is current: entry = where idle ended
  }

  // --- update -------------------------------------------------------------------------
  /**
   * Advance the state machine one frame.
   * @returns {boolean} shouldApply — false only on the takeover frame (no
   *   snap); main.js applies desiredCamera() only when true.
   */
  function update(dtSeconds, hadInput) {
    state.justTookOver = false; // set only on the takeover update below
    captureEntry();             // boot: the first feed arrives before the first update

    if (hadInput) {
      takeover();
      return false;
    }

    if (state.mode === 'intro') state.mode = 'tour'; // the tour runs from boot

    switch (state.mode) {
      case 'tour': {
        const shot = SHOTS[state.shotIndex];
        state.phaseT += dtSeconds;
        if (state.phase === 'travel' && state.phaseT >= shot.travel) {
          state.phase = 'dwell';
          state.phaseT -= shot.travel; // carry the sub-frame remainder
        } else if (state.phase === 'dwell' && state.phaseT >= shot.dwell) {
          beginShot((state.shotIndex + 1) % SHOTS.length); // wrap 12 → 1
          captureEntry(); // entry = the camera where the shot ended
        }
        computeTourGoal(SHOTS[state.shotIndex]);
        break;
      }
      case 'free': {
        state.idleTimer += dtSeconds;
        if (state.idleTimer >= idleSeconds) {
          resumeTour();
          computeTourGoal(SHOTS[state.shotIndex]); // first tour goal this frame (phaseT = 0 → the entry)
        } else {
          computeFreeGoal();
        }
        break;
      }
      case 'flyto': {
        state.phaseT += dtSeconds;
        if (state.phaseT >= SCALE.flySeconds) {
          // Arrival: free with focus retained (the camera tracks the body).
          state.mode = 'free';
          state.idleTimer = 0;
          baselineTracking();
          computeFreeGoal();
        } else {
          computeFlyGoal();
        }
        break;
      }
      default:
        computeFreeGoal(); // unreachable: intro became tour above
    }

    lastTarget.x = goalTarget.x; lastTarget.y = goalTarget.y; lastTarget.z = goalTarget.z;
    return true;
  }

  // --- public API -------------------------------------------------------------------
  function desiredCamera(outPos, outTarget) {
    outPos.x = goalPos.x; outPos.y = goalPos.y; outPos.z = goalPos.z;
    outTarget.x = goalTarget.x; outTarget.y = goalTarget.y; outTarget.z = goalTarget.z;
  }

  function flyTo(name) {
    state.mode = 'flyto';
    state.focus = name;
    state.phaseT = 0;
    state.idleTimer = 0; // an intentional move; idle restarts from arrival
    flyTarget = name;
    flyRadius = BODIES[name].radius;
    readCamPos(flyStart);
    entryTarget.x = lastTarget.x; entryTarget.y = lastTarget.y; entryTarget.z = lastTarget.z;
    // Preserve the current camera↔body direction: the flight arrives on the
    // side the camera is already on (body → camera, normalized). A degenerate
    // camera-at-body center falls back to +Z.
    getBodyPosition(name, bodyScratch);
    const dx = flyStart.x - bodyScratch.x;
    const dy = flyStart.y - bodyScratch.y;
    const dz = flyStart.z - bodyScratch.z;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-9) {
      flyDir.x = dx / len; flyDir.y = dy / len; flyDir.z = dz / len;
    } else {
      flyDir.x = 0; flyDir.y = 0; flyDir.z = 1;
    }
  }

  function setFocus(name) {
    state.focus = name;
    if (name !== null && state.mode === 'free') baselineTracking();
  }

  // Boot: the tour plays from shot 0 immediately (no idle wait). The entry is
  // captured lazily on the first update, once main has fed the camera.
  beginShot(0);

  return {
    update,
    desiredCamera,
    state,
    setCameraPosition(v) { camRef = v; },
    flyTo,
    setFocus,
    get mode() { return state.mode; },
  };
}
