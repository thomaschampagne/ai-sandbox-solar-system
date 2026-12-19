// Entry point. T7: real scene — renderer + Milky Way skybox + starfield +
// sun shader + planets/moon/rings/belt/orbit lines + sim clock, plus the
// quality watchdog, debug overlay, and public test API. T8: the render loop
// routes through the post-processing composer (js/postfx.js) when enabled.
// T9: the attract-tour director (js/director.js) drives the camera — tour /
// takeover / idle resume / fly-to — and window.solarSystem gains flyTo.
// T10: the UI shell (js/ui.js) — loader, title/info cards, hint, credits,
// resume + fallback overlays — with the guard path upgraded to the fallback
// card (?fallback=1 or a failed capability/import skips 3D init entirely).
// T11: pointer input (tap-to-fly with generous hit spheres, fine-pointer
// hover highlight), context-loss recovery (idempotent re-boot behind the
// resume overlay), and the final window.solarSystem API (+ version).
import { parseOverrides, detectProfile, applyOverrides, createWatchdog } from './quality.js';
import { SCALE, BODIES, COPY, buildCardData } from './data.js';
import { createSimClock } from './sim.js';
import { createDirector } from './director.js';
import { initUI, shouldShowFallback } from './ui.js';

const canvas = document.getElementById('scene');
const debugEl = document.getElementById('debug');

/**
 * Exhibit version, exposed as window.solarSystem.version (controller
 * clarification 3). package.json is private and carries no version field, so
 * this literal constant is the source of truth — bump it by hand with
 * releases.
 */
const APP_VERSION = '1.0.0';

/** Tap detection (controller clarification 2): travel < 6 px, duration < 400 ms. */
const TAP_TRAVEL_PX = 6;
const TAP_DURATION_MS = 400;

/** Context-loss recovery window before the silent reload (brief). */
const RECOVERY_TIMEOUT_MS = 5000;

function hasWebGL2() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext(); // release the probe context right away
  return true;
}

// T10: the UI shell is built on EVERY path (including the fallback), so the
// loader / old-browser card always have somewhere to live.
const ui = initUI({ root: document.getElementById('ui'), copy: COPY });

const overrides = parseOverrides(new URLSearchParams(location.search));

// --- context-loss recovery wiring (T11) --------------------------------------
// These two listeners live at MODULE level (attached once, before any boot)
// so they survive the per-boot teardown of a context-loss re-boot — the boot
// they belong to is tracked by `currentBoot`, assigned at the end of start().
// The webglcontextlost listener MUST preventDefault(): that is what tells the
// browser the page intends to recover (without it the context stays lost for
// good). three.js's own renderer listeners also preventDefault and set its
// internal _isContextLost flag (r187 render() early-returns while lost), so
// no GL call can slip through even if a frame raced the loss event.
let currentBoot = null;
// Loss/restore events that land while no boot is registered (start() still
// starting up — the module handler had no boot to hand them to). Re-checked
// at the end of start() so a mid-boot loss still enters the recovery state.
let lostWhileBooting = false;
let restoredWhileBooting = false;

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  if (currentBoot) currentBoot.onContextLost();
  else lostWhileBooting = true;
});

canvas.addEventListener('webglcontextrestored', () => {
  if (currentBoot) currentBoot.onContextRestored();
  else restoredWhileBooting = true;
});

// Fallback semantics (controller ruling 3): ?fallback=1 OR an environment
// failure → showFallback() and SKIP 3D init entirely (no WebGL context
// creation beyond the probe, no texture fetches, no director). The ||
// short-circuits, so ?fallback=1 never even runs the probe. This upgrades
// T1's blank-canvas guard: its failure UX is now the fallback card.
// (shouldShowFallback already returns "show the card" — no second negation.)
if (overrides.fallback || shouldShowFallback({
  webgl2: hasWebGL2(),
  importmap: HTMLScriptElement.supports?.('importmap'),
})) {
  ui.hideLoader();
  ui.showFallback();
} else {
  let THREE = null;
  try {
    THREE = await import('three');
  } catch (error) {
    // Module/import path failure is an environment failure too.
    console.warn('[solar-system] three.js failed to load; showing the fallback card.', error);
  }
  if (THREE) start(THREE, { ui, overrides });
  else {
    ui.hideLoader();
    ui.showFallback();
  }
}

// --- teardown helpers (T11 context-loss re-boot) --------------------------------
// Material texture slots that three's built-in materials carry maps in
// (shader materials carry theirs through `uniforms`, handled below).
const MATERIAL_TEXTURE_SLOTS = [
  'map', 'alphaMap', 'bumpMap', 'normalMap', 'emissiveMap',
  'specularMap', 'envMap', 'lightMap', 'aoMap',
];

/** Dispose a material's textures (uniform values + known map slots), then itself. */
function disposeMaterial(material) {
  const uniforms = material.uniforms;
  if (uniforms) {
    for (const name of Object.keys(uniforms)) {
      const value = uniforms[name].value;
      if (value && value.isTexture) value.dispose();
    }
  }
  for (const slot of MATERIAL_TEXTURE_SLOTS) {
    const texture = material[slot];
    if (texture && texture.isTexture) texture.dispose();
  }
  material.dispose();
}

/**
 * Traverse-dispose every GPU resource in the scene graph: geometries,
 * materials (+ their textures), InstancedMesh instance buffers. Shared
 * resources (the hit spheres' geometry/material) are disposed more than once
 * — three's dispose paths are idempotent, and after a context loss every GL
 * object is gone anyway, so this is mostly CPU-side bookkeeping.
 */
function disposeSceneTree(scene) {
  scene.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    if (object.isInstancedMesh) object.dispose();
    const material = object.material;
    if (Array.isArray(material)) {
      for (const m of material) disposeMaterial(m);
    } else if (material) {
      disposeMaterial(material);
    }
  });
}

async function start(THREE, { ui, overrides }) {
  const debugOn = new URLSearchParams(location.search).get('debug') === '1';
  if (debugOn) debugEl.hidden = false;

  // --- quality profile: query overrides beat device detection -------------
  // (overrides parsed once at module top level — the fallback check needs
  // them before any 3D init decision.)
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

  // Loader hook (T10): every TextureLoader flow runs through the default
  // manager — drive the loader bar from its progress events. Failures never
  // block the bar (itemError still counts the item done; loadOrWarn owns
  // the graceful-degradation policy below).
  THREE.DefaultLoadingManager.onProgress = (url, loaded, total) => {
    ui.setLoading(total > 0 ? loaded / total : 0);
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
  // T7 carry-over (T11 fix, disclosed): hoist the bodies-Map iteration into a
  // plain array — the render loop's `bodies.bodies.values()` allocated a
  // fresh Map iterator every frame (soak heap-growth hygiene). The Map is
  // built once in createBodies and never mutated afterwards.
  const bodyList = [...bodies.bodies.values()];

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
    // T10: shot events drive the title card. Card shots render via
    // buildCardData (render-only — it hands out COPY's stats arrays BY
    // REFERENCE; ui.js never mutates them). Non-card shots clear it.
    onEvent(type, shot) {
      if (type !== 'shot') return;
      if (shot.card) ui.showTitleCard(buildCardData(shot.body));
      else ui.hideTitleCard();
    },
  });

  // Task 3: selector row clicks — flyTo FIRST (it sets focus and leaves tour
  // mode, so the takeover works mid-attract-tour); showInfoCard is
  // idempotent with the frame loop's change-gated sync below.
  ui.setBodySelectHandler((name) => {
    director.flyTo(name);
    ui.showInfoCard(name);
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
    // T11 (controller clarification 3): APP_VERSION — a literal constant,
    // because package.json is private and carries no version field.
    version: APP_VERSION,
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
      starfield.setPixelRatio(renderer.getPixelRatio()); // keep star point sizes on the tier's capped pixel ratio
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
  // Context-loss state (T11): the loop must never render on a lost context.
  let contextLost = false;
  let recoveryTimer = null;
  // Pointer-input state (T11): fine-pointer hover highlight + tap detection.
  // The raycaster/ndc scratch objects are reused — no per-event allocation
  // from our side (three allocates the tiny intersection list itself).
  const finePointer = matchMedia('(pointer: fine)');
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hoverName = null;
  let pointerDown = null; // {id, x, y, time} of the live pointerdown, for taps
  // T10 UI-sync state (change-detecting: the frame loop writes to the DOM
  // only when a decision actually flips): last mode seen by the card sync,
  // and the info card's visibility + focused body.
  let lastMode = state.mode;
  let infoCardVisible = false;
  let infoCardFocus = null;
  let lastSelectorFocus = null; // Task 3: change-gated selector-row sync
  // Cursor-idle bookkeeping (brief: 3 s no input → body.idle; re-armed on
  // any pointer activity). lastInputAt shares the rAF timestamp timeline.
  const CURSOR_IDLE_MS = 3000;
  let lastInputAt = performance.now();
  let cursorIdle = false;

  function frame(now) {
    // Context-loss guard (T11): pause() already stopped the loop on loss;
    // this covers a resume() that raced the loss (e.g. visibilitychange).
    if (contextLost) {
      rafId = null;
      return;
    }
    rafId = requestAnimationFrame(frame);
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;

    // T10: cursor hides after 3 s without input; the raw listeners below
    // re-arm it (noteInput).
    if (!cursorIdle && now - lastInputAt >= CURSOR_IDLE_MS) {
      cursorIdle = true;
      ui.setCursorIdle(true);
    }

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
    for (const body of bodyList) body.update(dt, state.simDays);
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

    // Task 3: the selector's active row follows focus — change-gated so the
    // frame loop never writes to the DOM without a decision flipping.
    if (state.focus !== lastSelectorFocus) {
      lastSelectorFocus = state.focus;
      ui.setActiveBody(state.focus);
    }

    // T10 card sync (controller ruling 2): the info card is driven off focus
    // CHANGES plus mode transitions — show while a body is focused and the
    // mode is not tour/intro; hide on focus → null OR mode → tour/intro (the
    // tour leads with its title cards; a stale info card must not linger
    // over them — focus PERSISTS across idle resume, so the mode transition
    // is what clears it). Change-detecting: no DOM writes when unchanged.
    const wantInfo = state.focus !== null && state.mode !== 'tour' && state.mode !== 'intro';
    if (wantInfo !== infoCardVisible || (wantInfo && state.focus !== infoCardFocus)) {
      infoCardVisible = wantInfo;
      infoCardFocus = state.focus;
      if (wantInfo) ui.showInfoCard(state.focus);
      else ui.hideInfoCard();
    }
    if (state.mode !== lastMode) {
      // A mode leaving tour/intro cancels the tour's title card (takeover /
      // fly-to mid-shot); entering tour is covered by the shot event itself.
      if (state.mode !== 'tour' && state.mode !== 'intro') ui.hideTitleCard();
      lastMode = state.mode;
    }

    orbits.update(root.camera, state.simDays, director.mode === 'free');
    if (postfx.enabled) {
      root.controls.update(); // damping needs a per-frame update (root.render() does it on the fallback path)
      postfx.render(dt);
    } else {
      root.render();
    }

    if (!readyMarked) {
      readyMarked = true;
      // T10: the loader's `hidden` PROPERTY flips on the first rendered
      // frame (test-pinned semantics); the hint pill rises with the scene
      // and its wording adapts to the pointer type (DESIGN.md).
      ui.hideLoader();
      ui.setHint(env.coarsePointer ? 'touch' : 'mouse');
      // T11: the first rendered frame post-restore clears the resume
      // overlay (a no-op on the first boot, where it was never shown).
      ui.hideResume();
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

  // --- context-loss recovery (T11) -------------------------------------------
  // Driven by the module-level webglcontextlost listener (which already
  // called preventDefault()). Pause the loop — GL calls on a lost context
  // are no-ops at best and spam/warn at worst — show the resume overlay,
  // and arm the silent-reload timer in case restoration never completes.
  function onContextLost() {
    if (contextLost) return;
    contextLost = true;
    pause();
    ui.showResume();
    recoveryTimer = setTimeout(() => location.reload(), RECOVERY_TIMEOUT_MS);
  }

  // Full idempotent re-boot. Tear the old boot down FIRST (synchronously,
  // before any await: renderer.dispose() removes three.js's own canvas
  // listeners, so its internal restore handler never runs on the dead
  // renderer), then re-run start(): the new renderer picks up the RESTORED
  // context from the same canvas (getContext returns the existing context),
  // textures are re-fetched (browser-cached), and the loop restarts — the
  // first rendered frame hides the resume overlay. The old window.solarSystem
  // keeps answering getState() with the pinned shape until the new boot
  // replaces it, so the state shape is stable across the whole episode.
  async function onContextRestored() {
    try {
      if (recoveryTimer !== null) {
        clearTimeout(recoveryTimer);
        recoveryTimer = null;
      }
      teardown();
      await start(THREE, { ui, overrides });
    } catch {
      location.reload(); // re-boot failed: the silent-reload path is the safe exit
    }
  }

  // --- listeners (T9 raw takeover + T10 cursor-idle + T11 input) --------------
  // Every add below has a matching remove in teardown() — the re-boot path
  // must never double-add.
  function onVisibilityChange() {
    if (document.hidden || contextLost) pause();
    else resume();
  }

  function onResize() {
    root.resize();
    postfx.setSize(window.innerWidth, window.innerHeight); // CSS pixels; the composer scales by its pixel ratio
  }

  // --- raw takeover listeners (T9, controller clarification 1) -----------------
  // During the tour controls.enabled === false, and r187 OrbitControls
  // suppresses its own pointer handlers when disabled — so takeover must be
  // detected with RAW events, not OrbitControls events. Bare hover (pointer
  // move without buttons) must NOT count: a cursor crossing a museum screen
  // shouldn't break the attract tour. One listener set covers both modes —
  // in free mode OrbitControls also handles the gesture; the flag is
  // idempotent. T10 adds cursor-idle bookkeeping: ANY pointer activity (even
  // bare hover) wakes the cursor, while only real gestures feed hadInput.
  function noteInput() {
    lastInputAt = performance.now();
    if (cursorIdle) {
      cursorIdle = false;
      ui.setCursorIdle(false);
    }
  }

  // --- pointer input (T11, controller clarification 2) -------------------------
  // Tap = pointer travel < 6 px within < 400 ms. A tap raycasts the
  // invisible hit spheres (planets.js hitTargets; r187's Raycaster picks
  // invisible objects — it gates on layers only): a hit flies to the body
  // and shows its info card; empty space releases focus. Esc does the
  // release too. Bare hover NEVER feeds hadInput (T9 ruling) — on a fine
  // pointer it only re-arms the cursor, brightens the body's label, and
  // sets the canvas cursor.
  function pickBody(clientX, clientY) {
    // Pre-first-frame guard: scene/camera matrixWorlds are still identity
    // until the first render, so a click during loading would raycast
    // garbage. No picking until the scene has actually rendered once.
    if (!readyMarked) return null;
    ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, root.camera);
    const hits = raycaster.intersectObjects(bodies.hitTargets, false);
    return hits.length > 0 ? hits[0].object.userData.bodyName : null;
  }

  function setHover(name) {
    if (name === hoverName) return;
    if (hoverName !== null) {
      const previous = labelRoot.querySelector(`[data-body-name="${hoverName}"]`);
      if (previous) previous.classList.remove('hovered');
    }
    hoverName = name;
    if (name !== null) {
      const label = labelRoot.querySelector(`[data-body-name="${name}"]`);
      if (label) label.classList.add('hovered');
    }
    canvas.style.cursor = name !== null ? 'pointer' : '';
  }

  function onPointerDown(e) {
    hadInput = true;
    noteInput();
    ui.closeSelectorPanel(); // any canvas interaction closes the phone panel
    pointerDown = { id: e.pointerId, x: e.clientX, y: e.clientY, time: performance.now() };
  }

  function onPointerMove(e) {
    if (e.buttons > 0) hadInput = true;
    noteInput();
    if (finePointer.matches) setHover(pickBody(e.clientX, e.clientY));
  }

  function onPointerUp(e) {
    const down = pointerDown;
    pointerDown = null;
    if (down === null || down.id !== e.pointerId) return;
    const travel = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const duration = performance.now() - down.time;
    if (travel >= TAP_TRAVEL_PX || duration >= TAP_DURATION_MS) return; // a drag, not a tap
    const name = pickBody(e.clientX, e.clientY);
    if (name !== null) {
      director.flyTo(name);
      ui.showInfoCard(name); // idempotent with the frame loop's change-gated sync (T10)
      // The tap IS the takeover: consume the pending raw-input flag so the
      // same frame's director.update() doesn't cancel the fly-to with a
      // takeover (pointerdown and a fast tap usually land in one frame gap).
      hadInput = false;
    } else {
      director.setFocus(null);
      ui.hideInfoCard();
    }
  }

  function onPointerCancel() {
    pointerDown = null;
  }

  function onWheel() {
    hadInput = true;
    noteInput();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      // Task 3: an OPEN phone panel consumes the first Esc — the camera
      // stays untouched (matchMedia-guarded inside closeSelectorPanel).
      if (ui.closeSelectorPanel()) return;
      // DESIGN.md:131/143 — any user input immediately takes over control
      // (mid-shot cancel, no snap). Esc doubles as card-release in free mode;
      // feeding the raw-input flag makes the next director.update() run
      // takeover(), which also clears an in-flight fly-to (T9 semantics).
      hadInput = true;
      director.setFocus(null);
      ui.hideInfoCard();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onResize);

  // --- teardown (T11 re-boot path) ---------------------------------------------
  // Removes every listener this boot added, resets the DOM state it owns, and
  // disposes its GPU resources (scene-graph traversal + renderer + controls +
  // composer). The re-boot's start() then re-adds everything from scratch —
  // no double-add, no leaks across context-loss cycles.
  function teardown() {
    currentBoot = null;
    pause();
    if (recoveryTimer !== null) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    setHover(null); // clears the label class + the inline canvas cursor
    ui.setBodySelectHandler(null); // no stale-director clicks during the re-boot gap
    ui.hideInfoCard(); // a tap during the lost episode must not leave a stale card
    ui.hideTitleCard();
    ui.setCursorIdle(false);
    labelRoot.remove();
    root.controls.dispose();
    postfx.dispose();
    disposeSceneTree(root.scene);
    renderer.dispose(); // also removes three.js's own canvas listeners
  }

  // A loss that landed while this boot was still starting up (the module
  // handler had no boot to hand it to): enter recovery now that the boot
  // exists. A loss AND a restore in the same window means the fresh context
  // is already good (three's renderer listeners caught both) — boot normally.
  if (lostWhileBooting) {
    lostWhileBooting = false;
    const restoredToo = restoredWhileBooting;
    restoredWhileBooting = false;
    if (!restoredToo) onContextLost();
  } else {
    restoredWhileBooting = false;
  }

  // Register this boot with the module-level context-loss listeners.
  currentBoot = { onContextLost, onContextRestored };

  resume();
}
