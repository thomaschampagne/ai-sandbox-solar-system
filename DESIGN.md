# Solar System — Online Exhibit — Design

Date: 2026-12-18
Status: builder-checked, pending owner approval
Deliverable: static web folder — published online, and equally runnable offline
from a copied folder on any static server; three.js vendored locally.

## Intent & why

A public piece published online for anyone — smartphone visitors, laptop
visitors, and museum screens (possibly in kiosk mode). The owner's priorities,
in their words: "put effort on graphism, shaders, … planets, stars fidelity"
and a "wow effect". Success = a visitor stops, stares, and interacts; the piece
never needs a technician; it loads acceptably on a phone over a mobile network.

## Audience & setting

One build, two contexts:

1. **General web visitors (majority on phones)** — iOS Safari + Android Chrome,
   375–1300 px wide screens, DPR 2–3, touch-first, variable networks (4G/5G
   common, occasional 3G), mid-range GPUs with shared memory.
2. **Museum screen** — large display (1080p–4K), viewed from 1–5 m, possibly
   kiosk/fullscreen, unattended for long stretches (attract mode), possibly an
   integrated GPU, running 8–12 h/day.

Browser floor: evergreen Chrome/Edge/Safari/Firefox from ~2023 (import maps +
WebGL2). Anything older gets a polite "browser too old" card — never a blank
screen. (Owner confirmed online publication; the museum machine is assumed to
run a recent browser — flag it if that's wrong.)

## Goals

1. Photoreal planets: real surface maps, recognizable Earth (continents,
   clouds, night-side city lights), banded gas giants, ringed Saturn.
2. Cinematic shader work: glowing roiling sun + corona, atmospheric rim light,
   shader starfield + Milky Way, bloom, ACES tone mapping.
3. Attract mode: automatic cinematic tour with title cards; runs immediately
   for first-time visitors and resumes after idle; obvious takeover on input.
4. Direct interaction everywhere: mouse or touch — drag to orbit, pinch/scroll
   to zoom, tap a planet → fly-to + info card. Obvious without instructions.
5. Works on a mid-range smartphone: ≥ 30 fps, ~10 MB first load, small VRAM
   footprint; ≥ 60 fps target on desktop/integrated GPUs at 1080p.
6. Museum-grade robustness: runs 24/7, recovers from WebGL context loss (routinely
   on iOS), never shows a blank screen or an error, degrades gracefully.
7. No runtime third-party dependencies: everything same-origin (vendored
   three.js, bundled textures) — works from a copied folder offline, and can't
   break from URL rot.

## Non-goals

- No audio (ever).
- No true-to-scale distances (physically honest numbers live in the info cards).
- No backend, analytics, login, or CMS — all copy is static, in one editable file.
- No multi-language UI (copy block structured so translation is trivial later).
- No dwarf planets, spacecraft tracking, live telescope data, or AR/VR.
- No build step, no bundler, no npm dependencies at runtime.
- No PWA/service worker in v1.

## Anti-goals (failure modes to avoid)

- Requiring internet beyond serving the page itself (museum offline capability).
- Crashing, freezing, or leaking memory over hours of operation.
- Text too small or UI too busy to read from 3 m — or on a 375 px phone.
- Sub-30 fps on integrated GPUs / mid-range phones from an over-ambitious chain.
- A 45 MB+ download for phone visitors.
- Planets looking like "plausible fantasy" instead of the real solar system.
- A blank screen with no explanation on older browsers.

## Constraints

- Static files only; any static server or host (`python3 -m http.server`,
  `npx serve`, GitHub Pages, Netlify, …). `file://` will NOT work reliably
  (ES modules + texture CORS) — README must say so.
- three.js pinned and vendored locally (npm pack → `vendor/three/`), mapped via
  import map; MIT licensed.
- Textures: Solar System Scope, CC BY 4.0 — attribution required (visible
  credit line + README). Earth normal/specular maps from three.js examples
  (credit in README). All maps verified downloadable as of 2026-12-18.
- Two bundled texture sets, device-selected (~25 MB full + ~10 MB mobile);
  folder total ≤ ~40 MB.
- A build-time downscale step produces the shipped maps (tooling is the
  builder's call — e.g. sharp or Pillow); downloaded originals are not shipped.

## Approaches considered

1. **Bundled real textures + shader-heavy rendering (CHOSEN).** Download the
   texture catalog now; custom shaders provide the cinematic layer (sun
   surface, atmospheres, clouds, rings, starfield, bloom). Pros: maximum
   fidelity — the ask — while staying offline-capable; resolution tiers keep
   phones safe and downloads small. Cons: an assets folder (~40 MB) instead of
   one HTML file, attribution line, and a build-time downscale step.
2. **Fully procedural single HTML file.** Noise-shader planets, procedural
   stars. One file, zero assets — but planets are invented, not real. Fails
   the fidelity goal. Rejected.
3. **Hotlinked CDN textures.** Smallest folder, but third-party URL rot, no
   offline capability, and no control over resolution tiers. Rejected.

## Experience design

### Loading

- Elegant full-screen loader: dark background, project title, thin progress bar
  driven by THREE.LoadingManager. Fades into the scene when ready.
- Set size follows the device: ~10 MB mobile set, ~25 MB full set. Revisits are
  instant (browser caching; hosting notes in README).
- Individual texture failure → procedural color+noise substitute for that map;
  the loader counts failures but never blocks. The exhibit never dies for one
  missing file.
- Browsers without WebGL2/import-map support → polite card with an upgrade
  hint instead of a blank screen.

### Attract mode (idle tour)

- Idle = no touch/click/key for 45 s → tour resumes; on first load the tour
  starts automatically right after the loading screen.
- Choreographed camera director: eased dolly/crane shots between planets,
  camera tracking each planet's motion during its shot, slow drift so the frame
  is never static. Sketch of the loop (~4–5 min, builder tunes):
  1. Wide establishing shot from above the ecliptic, slow push-in.
  2. Low dramatic pass by the sun (corona + bloom hero moment).
  3. Mercury quick flyby → 4. Venus (cloud decks) → 5. Earth approach with the
     Moon; title card with Earth facts.
  6. Mars flyby → 7. crossing shot through the asteroid belt.
  8. Jupiter close pass (bands) → 9. **Saturn hero shot**: slow orbit around
     planet + rings, longest dwell (~20 s).
  10. Uranus (sideways tilt) → 11. Neptune (deep blue) → 12. pull back to the
     full system; "Touch/Click to explore" hint fades in.
- Title cards during shots: planet name (large), epithet, one-line fact, 2–3
  key stats. Fades, no hard cuts between cards and camera motion.
- Any user input immediately takes over control (mid-shot cancel, no snap).
  Cursor auto-hides after ~3 s idle. Hint wording adapts to pointer type
  ("Touch to explore" vs "Click any world to visit").

### Interaction

- Drag / one-finger drag: orbit around current focus (OrbitControls, damping
  on, pan disabled, zoom limited to sane bounds per focus target).
- Scroll / pinch: zoom.
- Tap/click a planet (raycast with generous invisible hit-spheres, scaled for
  small/far planets): camera flies to it (eased, ~2 s), then tracks it as it
  orbits; info card slides in.
- Close card / tap empty space / Esc: return to free orbit; after 45 s idle the
  tour resumes (director finds the nearest shot from the current camera).
- Hover brightening + pointer cursor only when `(pointer: fine)`.
- Tap targets ≥ 44 px. `touch-action` managed on the canvas (no double-tap
  zoom, no scroll hijack); `viewport-fit=cover`; heights via `dvh` with `vh`
  fallback.
- Planet name labels: DOM overlay (crisp text, projected each frame), faded by
  camera distance; hidden during tour shots except title cards.

### UI / typography

- System font stack only (no bundled fonts): e.g. `system-ui, -apple-system,
  "Segoe UI", Roboto, sans-serif`; sizes via `clamp()` — planet name ≥ 48 px at
  1080p, ≥ 28 px on a 375 px phone; generous letter-spacing, thin weights.
- Palette: near-black space, warm white text, per-planet accent used sparingly
  (card rule, label dot).
- Info card: side panel on wide screens, bottom sheet on narrow screens.
  Content: name, epithet ("the Red Planet"), one-sentence description, stat rows
  (diameter, day length, year length, distance from Sun), one "did you know".
  Real numbers — the exhibit's honesty anchor given compressed scale.
- Persistent unobtrusive credit line (bottom corner): "Planetary textures:
  Solar System Scope (CC BY 4.0) · three.js (MIT)"; wraps on small screens.
- ALL human-readable copy lives in one editable block (`js/data.js` COPY
  section) so a museum can translate/reword without touching logic.

## Simulation & scale

- Orbital periods: true relative ratios (Mercury 88 d … Neptune 60190 d), small
  true inclinations (Mercury 7°, others ≤ 3° for visibility), circular orbits
  (no eccentricity — visually negligible here, big complexity win).
- Time scale: default 1 real second = 0.5 Earth days → Earth year ≈ 12 min,
  Mercury orbit ≈ 3 min, Moon orbit ≈ 55 s. No user-facing speed control.
- Rotation: artistically decoupled from orbital time (true ratios would be a
  blur). Per-planet spin periods chosen to read well, keeping true ordering
  (Jupiter fastest ~10 s, Earth ~24 s, Venus slow + retrograde). Real axial
  tilts (Earth 23.4°, Uranus 97.8° sideways, Saturn 26.7°).
- Scale compression (starting values, builder may tune for composition):
  radii in scene units — Sun 8, Mercury 0.38, Venus 0.95, Earth 1.0, Moon 0.27,
  Mars 0.53, Jupiter 3.5, Saturn 3.0, Uranus 2.0, Neptune 1.9.
  Orbital distances — Mercury 16, Venus 22, Earth 28, Mars 36, belt 42–48,
  Jupiter 58, Saturn 76, Uranus 92, Neptune 106. Moon 2.2 from Earth.
  Camera: fov 45, near 0.1, far 3000, skybox radius 2000.
- Asteroid belt: instanced irregular rocks (low-poly noise-displaced
  icosahedra, 3–4 variants), slow differential rotation, dark grey, sun-lit.
  Count is quality-tiered (see Performance). Occasional shooting-star streaks.
- Lighting: PointLight at the Sun with decay tuned for the compressed scale
  (physical falloff would leave outer planets black), plus very low ambient
  fill. Artistically tuned, not physically exact.

## Rendering & effects (the "wow" checklist)

- Renderer: ACESFilmic tone mapping, sRGB output, antialias on, pixel ratio
  capped (1.75 desktop / 1.5 mobile, tier-adjusted).
- **Sun**: emissive surface shader — sun map modulated by animated FBM
  granulation, limb darkening, subtle chromospheric flicker; corona via
  additive billboard layers + soft glow sprite; drives the bloom.
- **Planets**: custom shader per planet class:
  - Day/night terminator with soft scattering blend; night side shows city
    lights (Earth, emissive-masked) — the most "wow" detail at close range.
  - Earth: day map + slowly-rotating cloud shell (parallax fake via slight
    scale/rotation offset) + specular ocean highlight + normal-mapped relief +
    atmosphere rim shell.
  - Atmosphere rim shell (planets with air; tuned color per planet — Venus
    creamy, Earth blue, Mars thin dusty, gas giants pale): fresnel-based
    additive shell, brighter on the sun-facing limb.
  - Gas giants: real band maps + very subtle animated turbulence distortion
    (optional, builder judgment — must not look like wobbling).
- **Saturn rings**: ring geometry textured with the 8192×500 RGBA strip; radial
  lighting + translucency; analytic planet-shadow darkening on the rings
  (required if cheap); ring shadow on planet optional.
- **Starfield / sky**: Milky Way equirect panorama on a background sphere (very
  slow drift) + foreground point-sprite stars with spectral-class color
  grading (O–M temperature → RGB), varied magnitude/size, gentle shader
  twinkle, rare meteor streaks.
- **Orbit lines**: thin, low-opacity, faded by camera distance; never dominant.
- **Post-processing**: UnrealBloomPass (threshold high enough that only the sun,
  corona, and brightest stars bloom — planets must NOT glow), optional subtle
  vignette + film grain via one ShaderPass (grain off on mobile/low tier). No
  depth-of-field (cost + hides detail on big screens).

## Device adaptation

- Initial quality tier from heuristics: coarse pointer OR viewport < 768 px OR
  `navigator.deviceMemory ≤ 4` OR `hardwareConcurrency ≤ 4` → start "medium",
  else "high"; the FPS watchdog adjusts from there (hysteresis).
- Texture set selection: same heuristics → mobile set (everything 2048×1024);
  otherwise the full set (heroes 4096×2048). Overrides: `?tex=mobile|full` and
  `?quality=high|med|low` (documented in README; useful for museum tuning and
  for testing both paths on one machine).
- iOS discipline: assume context loss under memory pressure is routine, not
  exceptional; hot loop allocation-free; VRAM budget ≤ ~150 MB with the mobile
  set, ≤ ~300 MB with the full set (maps + mipmaps + bloom buffers).

## Architecture & file layout

```
solar-system/
  index.html            # import map → vendor/three; canvas + UI overlay markup
  css/style.css         # UI, cards, loader, typography (responsive)
  js/
    main.js             # bootstrap, render loop, resize, visibility pause
    data.js             # PLANETS config + ALL copy strings (single text source)
    scene.js            # renderer, camera, lights, skybox sphere
    sun.js              # sun surface shader, corona, glow
    planets.js          # planet meshes + surface/atmosphere/cloud shaders
    rings.js            # Saturn ring geometry + shader
    starfield.js        # Milky Way, point stars, twinkle, meteors
    belt.js             # instanced asteroid belt
    orbits.js           # orbit lines + DOM label projection
    postfx.js           # composer, bloom, grain/vignette
    director.js         # attract tour, fly-to, idle detection, camera easing
    ui.js               # loader, title cards, info cards, hints, old-browser card
    quality.js          # device heuristics, texture-set pick, tiers, watchdog,
                        # context-loss recovery
  vendor/three/         # pinned three build + selected addons (npm pack extract)
  assets/textures/      # full set (heroes 4K, small bodies 2K)
  assets/textures-mobile/  # mobile set (everything 2K)
  README.md             # serve/host/kiosk instructions, credits, tuning knobs
```

- ES modules, no build step. three.js pinned (latest stable at build time),
  vendored from the npm tarball: `build/three.module.js` + needed
  `examples/jsm/` addons (OrbitControls, EffectComposer, RenderPass,
  UnrealBloomPass, ShaderPass, OutputPass, and their shader deps). Import map
  maps `three` and `three/addons/` to vendor paths.
- `data.js` holds the per-set texture manifest (paths + resolution policy) so
  the asset build step and runtime agree on filenames.

## Asset manifest (Solar System Scope unless noted; CC BY 4.0)

Base: `https://www.solarsystemscope.com/textures/download/`
Plus from three.js examples (`examples/textures/planets/`, credit in README):
`earth_normal_2048.jpg`, `earth_specular_2048.jpg`.

Resolution policy (decided after builder check + the smartphone pivot):

| Map | Full set | Mobile set |
|---|---|---|
| Sun | 4096×2048 (source is natively that) | 2048×1024 |
| Earth day / night / clouds | 4096×2048 (downscaled from 8192×4096) | 2048×1024 |
| Jupiter, Saturn | 4096×2048 (Jupiter source natively 4096×2048) | 2048×1024 |
| Venus atmosphere | 4096×2048 (4k source) | 2048×1024 |
| Milky Way panorama | 4096×2048 (downscaled from 8192×4096) | 2048×1024 |
| Mercury, Mars, Uranus, Neptune, Moon | 2048×1024 | 2048×1024 |
| Saturn ring alpha strip | 8192×500 as-is (64 KB) | as-is |
| Earth normal / specular (three.js) | 2048 | 2048 |

- Budgets: full set ≈ 23–25 MB, mobile set ≈ 8–10 MB, folder total ≤ ~40 MB.
- Build step: download → verify actual dimensions with `file` (the "8k" label
  lies sometimes: sun and Jupiter are natively 4096×2048) → downscale to the
  table → write both sets. Tooling: builder's choice (sharp, Pillow, …).
- Skip: `venus_surface.jpg` (invisible beneath clouds), fictional dwarf
  planets, `2k_stars.jpg` (Milky Way panorama suffices).

## Performance & robustness

- Adaptive quality tiers (high/med/low) via FPS watchdog with hysteresis
  (sustained < 45 fps → step down; sustained > 58 fps for 10 s → step up).
  Tiers adjust: bloom resolution/strength, star count (6–10k / 4–6k / 3k),
  asteroid count (3000 / 2000 / 1200), meteor frequency, grain on/off, pixel
  ratio cap (1.75 / 1.25 / 1.0; mobile capped at 1.5 even on "high").
- Initial tier from device heuristics (see Device adaptation).
- Pause rendering on `visibilitychange` hidden; resume cleanly — sim time
  accumulates from clamped frame deltas, so the clock never jumps.
- WebGL context loss: `webglcontextlost` → gentle "resuming…" overlay; on
  restore, rebuild the scene; if restore fails within ~5 s, silently reload.
- Texture fallbacks: per-map failure → procedural color+noise substitute.
- Zero per-frame allocations; no geometry/material creation after load phase.
- Targets: 60 fps desktop/integrated GPU @ 1080p; 30–60 fps mid-range phone.
  `?debug=1` shows FPS, current tier, and active texture set.

## Serving & deployment

- Local: `python3 -m http.server 8080` or `npx serve` in the folder; README
  states `file://` won't work and why.
- Online: any static host (GitHub Pages, Netlify, S3, …); no server-side
  requirements. README suggests long cache lifetimes for `assets/` and
  `vendor/`, and notes browser caching makes revisits instant.
- Museum kiosk: README section — Chromium `--kiosk --app=<url>`, auto-restart
  suggestion, GPU-acceleration check, and the offline option (copy the folder,
  serve locally; nothing else is needed).

## Verification plan

- Serve locally; check in a real browser. Headless Chromium screenshots if a
  chromium binary can be installed here (none present at writing time — builder
  may install one, else the owner eyeballs it; they will anyway).
- Desktop checklist: all 8 planets + Moon render with correct maps; sun shader
  animates; Milky Way + stars visible; bloom hits the sun only; attract tour
  runs end-to-end and loops; idle takeover works; fly-to + tracking + info
  cards for every planet; ring shadow visible; belt renders; labels project
  correctly; zero console errors; zero requests to non-same-origin origins;
  `?debug=1` FPS ≥ 50 on this machine; context-loss recovery via
  `WEBGL_lose_context`.
- Mobile checklist (real device if available, else Chrome device emulation
  with iPhone/Android presets): loads the mobile set (≤ ~12 MB transferred),
  ≥ 30 fps, bottom-sheet cards, generous tap targets, no double-tap zoom,
  context-loss recovery works.
- Old-browser path: force the fallback (builder's choice of test hook) and
  confirm the polite card renders.
- Long-run: ≥ 1 hour unattended with no leaks/errors (headless if possible).
- Both `?tex=` and `?quality=` overrides verified on desktop.

## Left to the builder (explicitly)

- Shader tuning (noise functions, corona shapes, atmosphere strength).
- Tour shot timings/paths, easing curves.
- Final compression distances if the starting table composes poorly.
- Ring-on-planet shadow trade-off (ring-on-planet shadow IS required).
- Meteor frequency, twinkle amplitude, tier thresholds.
- Label placement/occlusion, hit-sphere sizes.
- three.js version pin and addon file list.
- Downscale tooling choice; device-heuristic thresholds; exact mobile counts;
  the test hook for the old-browser fallback.

## Attribution (to ship in-page and in README)

"Planetary and sky textures: Solar System Scope — solarsystemscope.com (CC BY
4.0). Earth normal/specular maps: three.js examples. Built with three.js (MIT)."