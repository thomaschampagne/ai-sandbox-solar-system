# AGENTS.md

Guide for AI agents working in this repo.

**AI Basalt x Qwen4-35B-A3B-NVFP4 test project** — a static, no-build-step
three.js solar-system exhibit for museum kiosks and phones. Fully
same-origin: three.js is vendored under `vendor/three/` and the textures are
bundled under `assets/`; no backend, no runtime dependencies. `DESIGN.md` is
the binding design document.

## Commands

```sh
bun install              # dev tooling only (puppeteer, sharp)
bun run test             # PRIMARY test command — wraps: bun test --timeout 300000 tests/
node --test tests/       # equally-supported second runner — must also stay green
bun run serve            # static server → http://localhost:8181
bun run build:assets     # rebuild assets/ from source catalogs (needs network once)
```

Why the wrapper: bun's default per-test timeout is 5 s and the Chrome smoke
suites legitimately exceed it — raw `bun test tests/` without the flag fails
17/52. `bunfig.toml` `[test] timeout` was verified NOT to work in bun
1.5.0; only the CLI flag does. Never run bare `bun test` without the flag.

## Architecture map

- `index.html` — import map → `vendor/three/`; canvas + UI overlay markup.
- `css/style.css` — all UI styling; the pointer-events discipline lives here.
- `js/main.js` — bootstrap, render loop, resize, visibility pause, tap
  detection, context-loss recovery, selector wiring; `APP_VERSION` (bump by
  hand with releases — package.json is private and carries no version).
- `js/data.js` — all config + all copy: `SCALE`, `BODIES` (orbital/rotation/
  tilt data + texture manifests), `SELECTOR_ORDER`, `COPY` (every
  human-visible string), `texturePath()`.
- `js/scene.js` — renderer, camera, OrbitControls, lights, texture loading,
  skybox.
- `js/sun.js` — Sun visuals: emissive surface shader, corona layers, glow
  (the Sun's input/pick geometry lives in `planets.js`).
- `js/planets.js` — planet meshes + surface/atmosphere/cloud shaders;
  invisible pick spheres for all ten bodies, including the Sun's capped
  `SUN_HIT_RADIUS` sphere.
- `js/rings.js` — Saturn's rings: remapped RingGeometry, radial lighting,
  analytic planet shadow.
- `js/starfield.js` — point-sprite stars with twinkle, meteors, skybox drift.
- `js/belt.js` — instanced asteroid belt (deterministic placement from
  `sim.js`).
- `js/orbits.js` — orbit lines + DOM label projection.
- `js/sim.js` — pure simulation math (orbits, belt placement, easing, clock,
  colors): no three.js import, no DOM.
- `js/postfx.js` — composer chain RenderPass → UnrealBloomPass → grain/
  vignette ShaderPass → OutputPass; pinned constants (T8).
- `js/director.js` — attract tour (12 shots), takeover without snap, idle
  resume, eased fly-to + body tracking.
- `js/ui.js` — loader, title cards, info cards, hints, credits, body selector
  (desktop right-edge rail + phone toggle panel), old-browser card; exposes
  `setBodySelectHandler` / `setActiveBody` / `closeSelectorPanel`.
- `js/quality.js` — device heuristics, query-string overrides, tier ladder,
  FPS watchdog, context-loss recovery.
- `tools/serve.mjs` — dependency-free static file server (`bun run serve`;
  also backs the browser test suites on ephemeral ports).
- `tools/build-assets.mjs` — texture pipeline: download → sharp downscale →
  dimension re-verify → write both sets.
- `tests/` — 8 files / 52 tests, all `node:test` + `node:assert/strict`:
  `data` (config/copy/selector tables + Sun pick-sphere guard), `sim` (pure
  math), `assets` (pipeline outputs + size budget), `corona` (falloff
  invariants + a `js/sun.js` grep guard), `quality` (profile/overrides/
  watchdog), `director` (tour/takeover/fly-to), `smoke` + `integration`
  (headless Chromium; the 60 s soak lives in `integration`).

## Invariants — do not break

1. **DESIGN.md is binding.** Read it before changing design-level behavior;
   sync the doc (and README) in the same wave when reality moves.
2. **COPY-only strings.** Every human-visible string lives in `js/data.js`
   `COPY`. Never add app copy anywhere else; docs may quote it.
3. **Pointer-events discipline.** `#ui` and its children are
   `pointer-events: none` (orbit labels never intercept). The ONLY sanctioned
   exception: `#selector` (rail) and `#selector-toggle` (phone) are `auto`
   (controller ruling 1). Do not widen the exception.
4. **Allocation-free frame loop + change-gated DOM sync.** Zero per-frame
   allocations; DOM writes only on state change (e.g. the `lastSelectorFocus`
   gate in `main.js`).
5. **Bloom constants pinned (T8).** `js/postfx.js` bloom threshold/strength
   and chain order are pinned by the brief — only the Sun, corona, and
   brightest stars bloom; planets must NOT glow.
6. **Corona envelope + `tests/corona.test.js`.** That file mirrors the CORONA
   alpha expression from `js/sun.js` verbatim; change the GLSL falloff →
   change the mirror in the same commit (the GUARD test greps `sun.js`).
7. **Sun pick-sphere cap guard.** `SUN_HIT_RADIUS = 10` (`js/planets.js`)
   must stay strictly below Mercury's orbit (16) so taps in inner space keep
   releasing focus; `tests/data.test.js` guards it. Do not grow the radius.
8. **Fixed body set.** Sun + 8 planets + Moon — ten bodies
   (`SELECTOR_ORDER`). Pluto is OUT (owner ruling); no dwarf planets.
9. **Dual-runner tests.** Every test must pass under BOTH `bun run test` and
   `node --test tests/`. Never import `bun:test` — use `node:test` +
   `node:assert/strict`. Keep the `--timeout 300000` flag in the wrapper
   (bun's 5 s default fails 17/52).
10. **Relative URLs only.** The site is served from a GitHub Pages subpath
    (`/ai-sandbox-solar-system/`): all import-map, asset, and vendor URLs
    must be relative — never absolute `/...` paths.
11. **Puppeteer launch flags + SwiftShader caveat.** Browser tests launch
    Chromium with `--no-sandbox --enable-unsafe-swiftshader`. SwiftShader is
    software rendering: FPS is low and the quality watchdog may step tiers
    down mid-run — browser tests pin lenient thresholds; don't tighten
    tier/fps assertions or treat tier drift as a flake to "fix".
12. **Conventional commits.** `feat:` / `fix:` / `docs:` / `chore:` / `ci:`
    with an imperative subject.
13. **No build step, no runtime dependencies.** Plain ES modules + import
    map; never introduce a bundler, a runtime third-party dependency, or an
    absolute CDN URL.
