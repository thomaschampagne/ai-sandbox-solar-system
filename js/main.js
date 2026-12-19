// Entry point. T7: real scene — renderer + Milky Way skybox + starfield +
// sun shader + planets/moon/rings/belt/orbit lines + sim clock, plus the
// quality watchdog, debug overlay, and public test API. T8: the render loop
// routes through the post-processing composer (js/postfx.js) when enabled.
// T9: the attract-tour director (js/director.js) drives the camera — tour /
// takeover / idle resume / fly-to — and window.solarSystem gains flyTo.
// The T1 feature guard and overlay format stay.
import { parseOverrides, detectProfile, applyOverrides, createWatchdog } from './quality.js';
import { SCALE, BODIES } from './data.js';
import { createSimClock } from './sim.js';
import { createDirector } from './director.js';

const canvas = document.getElementById('scene');
const debugEl = document.getElementById('debug');

function hasWebGL2() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext(); // release the probe context right away
  return true;
}

if (!HTMLScriptElement.supports?.('importmap') || !hasWebGL2()) {
  // The "browser too old" card copy arrives in T10.
  const message = document.createElement('div');
  message.textContent = 'Solar System needs a recent browser with WebGL2 and import-map support.';
  message.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;padding:2rem;text-align:center;';
  document.body.appendChild(message);
} else {
  const THREE = await import('three');
  start(THREE);
}

async function start(THREE) {
  const debugOn = new URLSearchParams(location.search).get('debug') === '1';
  if (debugOn) debugEl.hidden = false;

  // --- quality profile: query overrides beat device detection -------------
  const overrides = parseOverrides(new URLSearchParams(location.search));
  const env = {
    coarsePointer: matchMedia('(pointer: coarse)').matches,
    innerWidth: window.innerWidth,
    deviceMemory: navigator.deviceMemory, // undefined on Firefox/Safari
    hardwareConcurrency: navigator.hardwareConcurrency,
  };
  const profile = applyOverrides(detectProfile(env), overrides);

  // --- scene ----------------------------------------------------------------
  const [{ createSceneRoot, makeSkybox, loadTexture, pixelRatioFor },
    { createStarfield }, { createSun },
    { createBodies }, { createBelt, beltCountFor }, { createOrbitLines },
    { createPostFX }] = await Promise.all([
    import('./scene.js'), import('./starfield.js'), import('./sun.js'),
    import('./planets.js'), import('./belt.js'), import('./orbits.js'),
    import('./postfx.js'),
  ]);

  const root = createSceneRoot({ canvas, profile, overrides });
  const { renderer, scene } = root;

  // Loader hook: T10's loading UI subscribes to progress; nothing visual yet.
  THREE.DefaultLoadingManager.onProgress = (url, loaded, total) => {
    // T10: drive the loader bar from here.
  };

  // ?texfail=<name> rejects that logical name immediately (test hook).
  // Sky/sun degrade gracefully on failure (warn, never error — the exhibit
  // must not show a blank screen); T7 owns procedural planet fallbacks.
  const loadOrWarn = (logicalName) =>
    loadTexture(logicalName, profile.texSet, { forceFail: overrides.texfail }).catch((error) => {
      console.warn(`[solar-system] texture "${logicalName}" unavailable; continuing without it.`, error);
      return null;
    });
  const [milkyway, sunTexture] = await Promise.all([loadOrWarn('milkyway'), loadOrWarn('sun')]);

  let skybox = null;
  if (milkyway) {
    skybox = makeSkybox(milkyway);
    scene.add(skybox);
  }
  const starfield = createStarfield({ scene, tier: profile.tier, texSet: profile.texSet, skybox });
  const sun = createSun({ scene, texSet: profile.texSet, texture: sunTexture });

  // --- planets, belt, orbit lines (T7) ---------------------------------------
  // Label container for orbits.js's DOM labels. Minimal placeholder styling
  // until T10 pins .orbit-label: keeps unstyled labels out of flow and
  // pointer-transparent.
  const labelRoot = document.createElement('div');
  labelRoot.id = 'labels';
  labelRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;';
  document.getElementById('ui').appendChild(labelRoot);

  const bodies = createBodies({
    scene,
    texSet: profile.texSet,
    tier: profile.tier,
    camera: root.camera,          // reserved for interface stability
    forceFail: overrides.texfail, // ?texfail= hook: planets own the fallbacks
  });
  const belt = createBelt({ count: beltCountFor(profile.tier) });
  scene.add(belt.mesh);
  // `bodies` (the createBodies result) carries getPosition, which is what
  // the orbit lines/labels need for live body positions.
  const orbits = createOrbitLines({ scene, labelRoot, bodies });

  // --- post-processing (T8) ----------------------------------------------------
  // Bloom + grain/vignette composer chain. Construction failure disables it
  // (enabled === false only in that case); the render loop below then falls
  // back to the plain renderer.render path and we warn exactly once here.
  const postfx = createPostFX({
    renderer,
    scene,
    camera: root.camera,
    tier: profile.tier,
    mobile: profile.texSet === 'mobile', // project mobile-profile keying (same as the pixel-ratio cap)
  });
  if (!postfx.enabled) {
    console.warn('[solar-system] post-processing unavailable; rendering without bloom/grain.');
  }

  // --- attract-tour director (T9) ----------------------------------------------
  // Pure state machine (js/director.js): 12-shot looping tour, takeover on
  // raw pointer input, idle resume at the nearest shot, eased fly-to with
  // body tracking. The director is three/DOM-free; main adapts:
  //  - bodies.getPosition needs a THREE.Vector3 out-param, so its result is
  //    bridged through a scratch vector into the director's plain {x,y,z};
  //  - the live camera position is fed every frame via setCameraPosition().
  // getBodyPosition resolves every name SHOTS references — planets, moon
  // (composed with Earth), 'sun' (world origin).
  const bodyProbe = new THREE.Vector3();
  const directorPos = new THREE.Vector3();
  const directorTarget = new THREE.Vector3();
  const directorOpts = {};
  // ?idle= passthrough: consume whatever numeric value arrives; a NaN or
  // non-positive value falls back to the director default (SCALE.idleSeconds).
  if (Number.isFinite(overrides.idleSeconds) && overrides.idleSeconds > 0) {
    directorOpts.idleSeconds = overrides.idleSeconds;
  }
  const director = createDirector({
    ...directorOpts,
    getBodyPosition(name, out) {
      const v = bodies.getPosition(name, bodyProbe);
      out.x = v.x; out.y = v.y; out.z = v.z;
      return out;
    },
    // T10 wires title/info cards to the 'shot' events.
  });

  // --- public API ------------------------------------------------------------
  const state = {
    fps: 0,
    tier: profile.tier,
    texSet: profile.texSet,
    mode: director.mode,           // T9: real mode from the director ('intro' at boot)
    focus: director.state.focus,   // T9: real focus from the director
    simDays: 0,    // accumulated by the sim clock below
    bodyCount: 1 + bodies.bodies.size, // sun + 8 planets + moon = 10
    postfx: postfx.enabled, // T8: real boolean — false only if the composer failed to construct
  };
  // ready resolves truthy after the first rendered frame: the smoke harness's
  // waitForFunction predicate awaits promise results (puppeteer ≥ 23), so a
  // bare Promise.resolve() would read as falsy.
  let markReady;
  const ready = new Promise((resolve) => { markReady = resolve; });
  window.solarSystem = {
    ready,
    getState: () => ({ ...state }),
    flyTo(name) {
      // Public API: never throw on an unknown body name (a bad call shouldn't
      // produce an uncaught error on a public screen) — check against the
      // data module's body table; valid names delegate to the director.
      if (Object.hasOwn(BODIES, name)) director.flyTo(name);
    },
  };

  // --- debug overlay -----------------------------------------------------------
  function refreshOverlay() {
    debugEl.textContent =
      `FPS: ${state.fps} | tier: ${state.tier} | tex: ${state.texSet} | bodies: ${state.bodyCount} | mode: ${state.mode}`;
  }

  // --- quality watchdog (controller ruling: T6 owns the wiring) ------------------
  const watchdog = createWatchdog({
    onTier(newTier) {
      state.tier = newTier;
      renderer.setPixelRatio(pixelRatioFor(newTier, profile.texSet));
      starfield.setTier(newTier);
      postfx.setTier(newTier); // T8: bloom resolution/strength + grain follow the tier
      if (debugOn) refreshOverlay();
    },
  });
  watchdog.forceTier(profile.tier); // boot-time overrides set the tier silently
  if (debugOn) refreshOverlay();

  // --- render loop ---------------------------------------------------------------
  // FPS is an EMA of per-second frame rates, published ~1×/s. Simulation
  // time comes from sim.js's clock: tick() clamps raw deltas to
  // SCALE.maxDtSeconds (a hidden tab can never cause a sim-time jump) and
  // scales by the days-per-second factor.
  const simClock = createSimClock({ now: () => performance.now() });
  let rafId = null;
  let lastTime = performance.now();
  let fps = 0;
  let seconds = 0;
  let frames = 0;
  let readyMarked = false;
  let fpsPublished = false;
  // Raw-input flag for the director (set by the listeners below, consumed by
  // each director.update() call).
  let hadInput = false;

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;

    seconds += rawDt;
    frames += 1;
    if (seconds >= 1) {
      const inst = frames / seconds;
      fps = fps === 0 ? inst : fps + (inst - fps) * 0.5;
      seconds = 0;
      frames = 0;
      state.fps = Math.round(fps);
      fpsPublished = true;
      if (debugOn) refreshOverlay();
    }

    // Clamped simulation step (days), and the same clamp expressed in
    // seconds for the update() paths and the watchdog.
    const simDays = simClock.tick();
    const dt = simDays / SCALE.timeScaleDaysPerSecond;
    state.simDays += simDays;

    // Sample every frame with the same fps value the overlay shows. The
    // pre-publication transient (~1 s) is skipped so boot-time fps=0 cannot
    // masquerade as a downgrade streak.
    if (fpsPublished) watchdog.sample(state.fps, dt);

    starfield.update(dt);
    sun.update(dt);
    for (const body of bodies.bodies.values()) body.update(dt, state.simDays);
    belt.update(dt);

    // Director (T9): the bodies have updated, so shot anchors read live
    // positions. Feed the camera, step the state machine, apply the goal
    // when it says to — the takeover frame applies nothing (no snap).
    director.setCameraPosition(root.camera.position);
    const apply = director.update(dt, hadInput);
    hadInput = false; // consume this frame's raw input
    if (apply) {
      director.desiredCamera(directorPos, directorTarget);
      root.camera.position.copy(directorPos); // .copy() accepts any {x,y,z}
      root.controls.target.copy(directorTarget);
    }
    // Tour/flyto are director-driven; free mode hands the camera to
    // OrbitControls (the raw takeover listeners below cover the disabled
    // phases — r187 OrbitControls fires nothing while disabled).
    root.controls.enabled = director.mode === 'free';
    state.mode = director.mode;
    state.focus = director.state.focus;
    orbits.update(root.camera, state.simDays, director.mode === 'free');
    if (postfx.enabled) {
      root.controls.update(); // damping needs a per-frame update (root.render() does it on the fallback path)
      postfx.render(dt);
    } else {
      root.render();
    }

    if (!readyMarked) {
      readyMarked = true;
      markReady(true);
    }
  }

  function pause() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function resume() {
    if (rafId === null) {
      lastTime = performance.now(); // the hidden interval must not become one giant frame
      rafId = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else resume();
  });

  addEventListener('resize', () => {
    root.resize();
    postfx.setSize(window.innerWidth, window.innerHeight); // CSS pixels; the composer scales by its pixel ratio
  });

  // --- raw takeover listeners (T9, controller clarification 1) -----------------
  // During the tour controls.enabled === false, and r187 OrbitControls
  // suppresses its own pointer handlers when disabled — so takeover must be
  // detected with RAW events, not OrbitControls events. Bare hover (pointer
  // move without buttons) must NOT count: a cursor crossing a museum screen
  // shouldn't break the attract tour. One listener set covers both modes —
  // in free mode OrbitControls also handles the gesture; the flag is
  // idempotent.
  canvas.addEventListener('pointerdown', () => { hadInput = true; });
  canvas.addEventListener('pointermove', (e) => { if (e.buttons > 0) hadInput = true; });
  canvas.addEventListener('wheel', () => { hadInput = true; }, { passive: true });

  resume();
}