# Solar System Exhibit — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a photoreal, cinematic 3D solar system web exhibit (online + museum-screen ready) from `DESIGN.md`: real texture maps, shader-driven visuals, attract-mode tour, touch/mouse interaction, smartphone-safe performance.

**Architecture:** Static ES-module folder, no build step. three.js pinned and vendored locally, wired via import map. Pure-logic modules (`data.js`, `sim.js`, `quality.js`, `director.js`) contain no three.js imports and no top-level DOM access so they unit-test under plain `node --test`; all visuals are pinned by a puppeteer smoke suite (`tests/smoke.test.js`) that grows with each rendering task. Two texture sets (full ~25 MB / mobile ~10 MB) are generated at build time by `tools/build-assets.mjs` and device-selected at runtime.

**Tech Stack:** three.js (vendored, latest stable pinned at build time), vanilla ES modules, puppeteer + node:test (tests), sharp (asset downscaling), node http static server (`tools/serve.mjs`).

**Spec:** `DESIGN.md` (project root). The plan argues from the spec; read both.

**Deviation from the spec's file list (one addition):** `js/sim.js` — pure simulation math (orbit positions, belt placement, easing, sim clock, spectral color). The spec left implementation details to the builder; this module exists so TDD can test the math without a browser. `js/orbits.js` keeps the spec's responsibility (orbit lines + DOM label projection, three.js side).

## Global Constraints

- Browser floor: evergreen Chrome/Edge/Safari/Firefox from ~2023 (import maps + WebGL2). Older → polite "browser too old" card, never a blank screen.
- Zero third-party requests at runtime; everything same-origin. No CDN, no web fonts.
- Folder total ≤ ~40 MB. Full set ≈ 23–25 MB, mobile set ≈ 8–10 MB. VRAM ≤ ~300 MB (full) / ≤ ~150 MB (mobile).
- Pixel-ratio caps: desktop 1.75 / mobile 1.5; per-tier caps 1.75 / 1.25 / 1.0.
- Stars 8000 / 5000 / 3000 (high/med/low); asteroids 3000 / 2000 / 1200; grain OFF on mobile.
- Idle = 45 s (override `?idle=<seconds>`). Time scale: 1 real second = 0.5 Earth days. Fly-to travel = 2 s. Camera fov 45, near 0.1, far 3000. Skybox radius 2000.
- Scale table (scene units, radius @ orbital distance): Sun 8 @ 0 · Mercury 0.38 @ 16 · Venus 0.95 @ 22 · Earth 1.0 @ 28 · Mars 0.53 @ 36 · belt 42–48 · Jupiter 3.5 @ 58 · Saturn 3.0 @ 76 · Uranus 2.0 @ 92 · Neptune 1.9 @ 106 · Moon 0.27 @ 2.2 from Earth.
- Tilts: Earth 23.4°, Uranus 97.8°, Saturn 26.7°. Rotation artistically decoupled: Jupiter fastest ~10 s, Earth ~24 s, Venus slow + retrograde.
- Renderer: ACESFilmicToneMapping, sRGB output. Bloom only on sun/corona/brightest stars — planets must NOT glow.
- Attribution string (exact, in-page + README): "Planetary and sky textures: Solar System Scope — solarsystemscope.com (CC BY 4.0). Earth normal/specular maps: three.js examples. Built with three.js (MIT)."
- No audio. ES modules only, no bundler. Tests: `node --test tests/` (pure units) + puppeteer smoke (`tests/smoke.test.js`).
- Query flags (document in README): `?debug=1`, `?tex=full|mobile`, `?quality=high|med|low`, `?idle=<seconds>`, `?texfail=<logicalName>`, `?fallback=1`.

## Review Focus

Failure modes the spec implies but feature tests wouldn't catch. Each is pinned to a named test in the owning task:

1. **Tab hidden for minutes → sim-time jump on resume.** `createSimClock` clamps dt to `SCALE.maxDtSeconds` (0.1). Test: `tests/sim.test.js` "clock clamps huge gaps" (T4).
2. **Missing/failed texture → planet must still render.** Per-map procedural fallback, zero uncaught errors. Test: smoke `?texfail=earth_daymap` (T7).
3. **Rapid input during tour/fly-to → instant takeover, no camera snap, no stuck mode.** `update()` returns `shouldApply=false` on takeover frames. Test: `tests/director.test.js` (T9).
4. **WebGL context loss (routine on iOS) → "resuming…" overlay → rebuild or silent reload, never permanent black.** Test: `tests/integration.test.js` via `WEBGL_lose_context` (T11).
5. **Phone ergonomics: no double-tap zoom / scroll hijack, correct viewport height.** Static assertions: `touch-action` on canvas, `dvh` + `vh` fallback in CSS, meta viewport with `viewport-fit=cover` (T10 smoke).

## File Structure

| File | Responsibility | Task |
|---|---|---|
| `index.html`, `css/style.css` | Page shell, import map, UI overlay markup + responsive styling | T1, T10 |
| `js/main.js` | Bootstrap, wiring, render loop, pointer input, test hooks | T1, grows T6–T11 |
| `js/data.js` | Pure: SCALE, BODIES, PLANET_ORDER, COPY, TEXTURE_FILES, texturePath(), buildCardData() | T2 |
| `js/sim.js` | Pure: orbitPosition, orbitLinePoints, beltPlacement, easeInOutCubic, createSimClock, temperatureToRGB | T4 |
| `js/quality.js` | Pure: parseOverrides, detectProfile, applyOverrides, createWatchdog | T5 |
| `js/scene.js` | Renderer, camera, controls, lights, skybox, texture loader (+ `?texfail` hook) | T6 |
| `js/starfield.js`, `js/sun.js` | Point stars + twinkle + meteors; Milky Way drift. Sun surface shader + corona | T6 |
| `js/planets.js`, `js/rings.js`, `js/belt.js`, `js/orbits.js` | Planet meshes/shaders; Saturn rings; instanced belt; orbit lines + DOM labels | T7 |
| `js/postfx.js` | Composer + bloom + grain/vignette, tier-aware | T8 |
| `js/director.js` | Pure: SHOTS, createDirector (attract tour, fly-to, idle, easing) | T9 |
| `js/ui.js` | Loader, title/info cards, hint, fallback card, resume overlay; pure shouldShowFallback | T10 |
| `tools/build-assets.mjs`, `tools/serve.mjs` | Asset download/downscale pipeline; static server (CLI + importable) | T1, T3 |
| `tests/*.test.js` | node:test units + puppeteer smoke/integration | T1–T11 |
| `README.md` | Serve/host/kiosk instructions, credits, tuning knobs, debug flags | T11 |

---

### Task 1: Scaffold, vendored three.js, smoke harness

**Files:**
- Create: `package.json`, `.gitignore`, `index.html`, `css/style.css`, `js/main.js`, `tools/serve.mjs`, `tests/smoke.test.js`, `vendor/three/**` (extracted)
- Test: `tests/smoke.test.js`

**Interfaces:**
- Consumes: nothing (first task).
- Produces:
  - `tools/serve.mjs` exports `createServer(rootDir, {port}) → http.Server`; CLI mode `node tools/serve.mjs [port=8080]` logs the URL.
  - Smoke harness pattern later tasks extend (all in `tests/smoke.test.js`): `startServer()`, `newPage()` (collects console `error` + `pageerror` into `page.errors`), and the shared `browser`/`srv` created in `test.before`.
  - `js/main.js` exposes `window.solarSystem = { ready: Promise, getState() }`; `getState()` initially returns `{fps, bodyCount: 0, tier: 'high', texSet: 'full', mode: 'free', focus: null, simDays: 0}`.

- [ ] **Step 1: git init + package.json**

Run `git init` in the project root (dedicated empty directory — no worktree needed). Create `package.json`:

```json
{
  "name": "solar-system",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test tests/",
    "serve": "node tools/serve.mjs 8080",
    "build:assets": "node tools/build-assets.mjs"
  }
}
```

`.gitignore` contents: `node_modules/` and `tools/cache/`. Commit: `git add -A && git commit -m "chore: scaffold project"`.

- [ ] **Step 2: Install dev dependencies**

Run: `npm i -D puppeteer sharp`
Verify: `node -e "import('puppeteer').then(async p => { const b = await p.default.launch({args:['--no-sandbox','--enable-unsafe-swiftshader']}); await b.close(); console.log('ok') })"` prints `ok`.

- [ ] **Step 3: Vendor three.js**

Run `npm view three version` → note version `V` (use it in the commit message). Then extract, mirroring the npm package layout under `vendor/three/`:

```bash
npm pack three@$V && tar -xzf three-$V.tgz && rm three-$V.tgz
mkdir -p vendor/three/build vendor/three/examples/jsm/controls vendor/three/examples/jsm/postprocessing vendor/three/examples/jsm/shaders
cp package/build/three.module.js vendor/three/build/
cp package/examples/jsm/controls/OrbitControls.js vendor/three/examples/jsm/controls/
cp package/examples/jsm/postprocessing/{EffectComposer,RenderPass,ShaderPass,MaskPass,Pass,UnrealBloomPass,OutputPass}.js vendor/three/examples/jsm/postprocessing/
cp package/examples/jsm/shaders/{CopyShader,LuminosityHighPassShader,OutputShader}.js vendor/three/examples/jsm/shaders/
rm -rf package
```

Commit: `git add vendor && git commit -m "chore: vendor three.js r$V"`.

- [ ] **Step 4: Write the failing smoke test**

`tests/smoke.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from '../tools/serve.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

export async function startServer() {
  const server = createServer(ROOT);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

export async function newPage(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 }); // desktop-ish: detectProfile → full set
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.errors = errors;
  return page;
}

let browser, srv;
test.before(async () => {
  srv = await startServer();
  browser = await puppeteer.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
});
test.after(async () => { await browser.close(); srv.server.close(); });

test('page loads, renders non-blank frame, zero errors, debug overlay works', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?debug=1`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 20000 });
  await page.waitForFunction('window.solarSystem.getState().fps > 0', { timeout: 10000 });
  const shot = await page.screenshot();
  assert.ok(shot.length > 20000, `frame looks blank (${shot.length} bytes)`);
  const overlay = await page.$eval('#debug', el => el.textContent);
  assert.match(overlay, /FPS/);
  assert.deepEqual(page.errors, []);
  await page.close();
});
```

Run: `node --test tests/smoke.test.js` — Expected: FAIL (no `index.html`/`main.js`/`serve.mjs` yet).

- [ ] **Step 5: Implement the scaffold**

`tools/serve.mjs`: dependency-free static server — extension→MIME map (html, js, css, json, jpg, png, svg, ico), serves files under `rootDir`, 404 otherwise; exports `createServer(rootDir)`; CLI entry logs the URL.

`index.html`: meta viewport `width=device-width, initial-scale=1, viewport-fit=cover`; import map `{"three": "./vendor/three/build/three.module.js", "three/addons/": "./vendor/three/examples/jsm/"}`; `<canvas id="scene">`, `<div id="ui">`, `<div id="debug" hidden>`; `<script type="module" src="./js/main.js">`.

`css/style.css`: body margin 0, overflow hidden, background #000, color #f5efe6; `#scene` fixed inset 0 with `touch-action: none`; `#debug` fixed top-left, monospace, small, semi-transparent.

`js/main.js` (T1 scope): guard — if `!HTMLScriptElement.supports?.('importmap')` or no WebGL2 context available, render a plain visible message div ("browser too old" copy arrives in T10) and stop. Otherwise: renderer (antialias true), placeholder scene (black bg, gray SphereGeometry(1) at origin, directional light), `PerspectiveCamera(45, aspect, 0.1, 3000)` at (0, 0, 30) looking at origin; rAF loop with `dt = Math.min(rawDt, 0.1)` inline clamp (replaced by `createSimClock` in T4), FPS EMA updated ~1×/s, resize handler, `visibilitychange` → pause/resume rAF. With `?debug=1`, `#debug` shows `FPS: nn | tier: high | tex: full | bodies: 0 | mode: free` (hardcoded until T5/T9). `window.solarSystem = { ready: Promise.resolve(), getState: () => ({...initial}) }` per Interfaces.

- [ ] **Step 6: Run tests**

Run: `node --test tests/` — Expected: smoke PASS (SwiftShader renders a non-blank frame; zero console errors).

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat: scaffold with vendored three.js and smoke harness"
```

---

### Task 2: Data module (`js/data.js`)

**Files:**
- Create: `js/data.js`, `tests/data.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces (used by T3, T4, T7, T9, T10):
  - `SCALE = { timeScaleDaysPerSecond: 0.5, maxDtSeconds: 0.1, skyboxRadius: 2000, camera: { fov: 45, near: 0.1, far: 3000 }, belt: { inner: 42, outer: 48 }, flySeconds: 2, idleSeconds: 45 }`
  - `BODIES` — object keyed `sun, mercury, venus, earth, mars, jupiter, saturn, uranus, neptune, moon`. Body shape:
    `{ name, displayName, kind: 'star'|'rocky'|'earth'|'gas'|'moon', radius, orbit: { distance, periodDays, inclinationDeg, phase0 } | null, rotation: { periodSeconds, tiltDeg, retrograde }, textures: { logicalName: true }, atmosphere: { colorHex, strength } | null, accentHex, parent?: 'earth' }`
    Sun: `kind 'star'`, `orbit null`, radius 8, textures `{surface: true}`, rotation `{periodSeconds: 60, tiltDeg: 0, retrograde: false}`. Moon: `orbit {distance: 2.2, periodDays: 27.3, inclinationDeg: 5, phase0: …}`, `parent: 'earth'`.
    Logical texture names: `sun, mercury, venus, earth_daymap, earth_nightmap, earth_clouds, earth_normal, earth_specular, mars, jupiter, saturn, ring_alpha, uranus, neptune, moon, milkyway`.
  - `PLANET_ORDER = ['mercury','venus','earth','mars','jupiter','saturn','uranus','neptune']`
  - `TEXTURE_FILES`: `logicalName → { full, mobile }` filenames, convention `<logical>_<res>.<ext>` (e.g. `earth_daymap_4096.jpg` / `earth_daymap_2048.jpg`; `ring_alpha_8192.png` in both sets; `earth_normal_2048.jpg` / `earth_specular_2048.jpg` in both sets).
  - `texturePath(logicalName, texSet)` → `'assets/textures/<full file>'` or `'assets/textures-mobile/<mobile file>'`.
  - `COPY = { ui: { title, tagline, loader, hintTouch, hintText, resume, oldBrowser, credits }, planets: { <name>: { epithet, blurb, stats: [[label, value], …], funFact } } }` — entries for **all 10 bodies** (8 planets + sun + moon; tour title cards and tap cards address every one). Stat rows per body kind — planets: Diameter, Day length, Year length, Distance from Sun (real values); sun: Diameter, Rotation, Surface temperature, Age; moon: Diameter, Day length, Orbital period, Distance from Earth.
  - `buildCardData(name)` → `{ displayName, epithet, blurb, stats, funFact, accentHex }`; throws on unknown name.
- Contract: module is pure — no three.js import, no top-level DOM access.

- [ ] **Step 1: Write the failing test**

`tests/data.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCALE, BODIES, PLANET_ORDER, TEXTURE_FILES, texturePath, buildCardData, COPY } from '../js/data.js';

test('every body has a complete config', () => {
  for (const [id, b] of Object.entries(BODIES)) {
    assert.equal(b.name, id);
    assert.ok(b.displayName && b.radius > 0, id);
    assert.ok(['star', 'rocky', 'earth', 'gas', 'moon'].includes(b.kind), id);
    if (b.kind !== 'star') assert.ok(b.orbit && b.orbit.distance > 0 && b.orbit.periodDays > 0, id);
    assert.ok(b.rotation && b.rotation.periodSeconds > 0, id);
  }
});

test('orbital periods match published values (±0.5%)', () => {
  const ref = { mercury: 87.97, venus: 224.7, earth: 365.25, mars: 687.0, jupiter: 4332.6, saturn: 10759, uranus: 30687, neptune: 60190 };
  for (const [n, d] of Object.entries(ref)) {
    assert.ok(Math.abs(BODIES[n].orbit.periodDays - d) / d < 0.005, `${n}: ${BODIES[n].orbit.periodDays}`);
  }
});

test('scale table matches the design', () => {
  assert.equal(SCALE.belt.inner, 42);
  assert.equal(SCALE.belt.outer, 48);
  assert.equal(SCALE.skyboxRadius, 2000);
  const dist = { mercury: 16, venus: 22, earth: 28, mars: 36, jupiter: 58, saturn: 76, uranus: 92, neptune: 106 };
  for (const [n, d] of Object.entries(dist)) assert.equal(BODIES[n].orbit.distance, d, n);
  assert.equal(BODIES.earth.radius, 1.0);
  assert.equal(BODIES.moon.orbit.distance, 2.2);
  assert.equal(BODIES.earth.rotation.tiltDeg, 23.4);
  assert.equal(BODIES.uranus.rotation.tiltDeg, 97.8);
});

test('texturePath resolves both sets', () => {
  assert.equal(texturePath('earth_daymap', 'full'), 'assets/textures/earth_daymap_4096.jpg');
  assert.equal(texturePath('earth_daymap', 'mobile'), 'assets/textures-mobile/earth_daymap_2048.jpg');
  assert.equal(texturePath('ring_alpha', 'full'), 'assets/textures/ring_alpha_8192.png');
  for (const [k, v] of Object.entries(TEXTURE_FILES)) assert.ok(v.full && v.mobile, k);
});

test('card data complete for all planets', () => {
  for (const n of PLANET_ORDER) {
    const c = buildCardData(n);
    assert.ok(c.displayName && c.epithet && c.blurb && c.funFact, n);
    assert.ok(c.stats.length >= 4, n);
  }
  // tour cards and tap cards also address the Sun and Moon:
  assert.ok(buildCardData('sun').epithet);
  assert.ok(buildCardData('moon').blurb);
  assert.throws(() => buildCardData('pluto'));
});

test('copy ui strings exist', () => {
  for (const k of ['title', 'loader', 'hintTouch', 'hintText', 'credits', 'oldBrowser', 'resume']) assert.ok(COPY.ui[k], k);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/data.test.js` — Expected: FAIL `Cannot find module '../js/data.js'`.

- [ ] **Step 3: Implement `js/data.js`**

All values pinned by Global Constraints + spec: radii/distances per scale table; `phase0` distinct fixed radians per planet (0.4–5.9, so nothing lines up at t=0); inclinations (deg): mercury 7, venus 3.4, earth 0, mars 1.9, jupiter 1.3, saturn 2.5, uranus 0.8, neptune 1.8; rotation periodSeconds: jupiter 10, saturn 11, neptune 13, uranus 14, mercury 15, earth 24, mars 23, venus 40 (`retrograde: true`), moon 55 (tidally locked); kinds: mercury/venus/mars rocky, earth 'earth', jupiter/saturn/uranus/neptune 'gas', moon 'moon'; atmosphere: venus `{colorHex: 0xe8d9b0, strength: 1.2}`, earth `{0x6fa8ff, 1.0}`, mars `{0xd99a6c, 0.35}`, uranus `{0x9ad4e8, 0.5}`, neptune `{0x4a6fe8, 0.6}`, gas-giant tints for jupiter/saturn (pale, strength ≤ 0.4); null for mercury/moon/sun; per-planet `accentHex` for UI. Real numbers in `stats` (e.g. Earth: `['Diameter','12,742 km'], ['Day length','24.6 h'], ['Year length','365.25 days'], ['Distance from Sun','149.6 million km']`). `TEXTURE_FILES` naming per Interfaces. Copy: evocative one-liners (`blurb`), epithets ("the Red Planet"), one `funFact` each, `COPY.ui` strings per spec (title "Solar System", hintTouch "Touch to explore", hintText "Click a planet to visit", credits = the exact attribution string, oldBrowser = polite upgrade message, resume = "Resuming…", loader = "Preparing the cosmos…").

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/data.test.js` — Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add js/data.js tests/data.test.js && git commit -m "feat: data module — bodies, scale, copy, texture manifest"
```

---

### Task 3: Asset pipeline (`tools/build-assets.mjs`)

**Files:**
- Create: `tools/build-assets.mjs`, `tests/assets.test.js`
- Generated + committed: `assets/textures/*`, `assets/textures-mobile/*`

**Interfaces:**
- Consumes: `TEXTURE_FILES`, `texturePath` from `js/data.js` (single source of truth for output filenames).
- Produces: `npm run build:assets` — idempotent; downloads sources to `tools/cache/` (gitignored; skips download when the cache file exists), downscales with sharp, writes to the exact `texturePath()` locations, prints per-set totals, exits non-zero if any expected output is missing.

Source table — Solar System Scope base `https://www.solarsystemscope.com/textures/download/`: `sun←8k_sun.jpg` (natively 4096×2048 — full set is a copy), `mercury←8k_mercury.jpg`, `venus←4k_venus_atmosphere.jpg`, `earth_daymap←8k_earth_daymap.jpg`, `earth_nightmap←8k_earth_nightmap.jpg`, `earth_clouds←8k_earth_clouds.jpg`, `mars←8k_mars.jpg`, `jupiter←8k_jupiter.jpg` (natively 4096×2048 — copy), `saturn←8k_saturn.jpg`, `ring_alpha←8k_saturn_ring_alpha.png` (copied as-is to both sets), `uranus←8k_uranus.jpg`, `neptune←8k_neptune.jpg`, `moon←8k_moon.jpg`, `milkyway←8k_stars_milky_way.jpg`. three.js examples base `https://threejs.org/examples/textures/planets/`: `earth_normal←earth_normal_2048.jpg`, `earth_specular←earth_specular_2048.jpg`.

Downscale targets — full set: heroes (`sun, earth_daymap, earth_nightmap, earth_clouds, jupiter, saturn, venus, milkyway`) → 4096×2048; small bodies (`mercury, mars, uranus, neptune, moon`) → 2048×1024; `ring_alpha`, `earth_normal`, `earth_specular` verbatim. Mobile set: everything except `ring_alpha` → 2048×1024; `ring_alpha`/`earth_normal`/`earth_specular` copied as-is. JPEG quality 82; PNGs untouched.

- [ ] **Step 1: Write the failing test**

`tests/assets.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { TEXTURE_FILES, texturePath } from '../js/data.js';

const VERBATIM = ['ring_alpha', 'earth_normal', 'earth_specular'];
const FULL_DIMS = {
  sun: [4096, 2048], earth_daymap: [4096, 2048], earth_nightmap: [4096, 2048],
  earth_clouds: [4096, 2048], jupiter: [4096, 2048], saturn: [4096, 2048],
  venus: [4096, 2048], milkyway: [4096, 2048],
  mercury: [2048, 1024], mars: [2048, 1024], uranus: [2048, 1024],
  neptune: [2048, 1024], moon: [2048, 1024],
  ring_alpha: [8192, 500], earth_normal: [2048, 2048], earth_specular: [2048, 2048],
};
const MOBILE_DIMS = Object.fromEntries(Object.entries(FULL_DIMS).map(([k, v]) =>
  [k, VERBATIM.includes(k) ? v : [2048, 1024]]));

async function checkSet(setName, dims) {
  for (const [logical, exp] of Object.entries(dims)) {
    assert.ok(TEXTURE_FILES[logical], `manifest missing ${logical}`);
    const p = texturePath(logical, setName);
    assert.ok(fs.existsSync(p), `missing ${p}`);
    const m = await sharp(p).metadata();
    assert.equal(`${m.width}x${m.height}`, exp.join('x'), `${setName}/${logical}`);
  }
}

test('full set: all files exist at policy dimensions', () => checkSet('full', FULL_DIMS));
test('mobile set: all files exist at policy dimensions', () => checkSet('mobile', MOBILE_DIMS));
test('total asset size within budget', () => {
  let total = 0;
  for (const dir of ['assets/textures', 'assets/textures-mobile'])
    for (const f of fs.readdirSync(dir)) total += fs.statSync(`${dir}/${f}`).size;
  assert.ok(total <= 40 * 1024 * 1024, `${(total / 1e6).toFixed(1)} MB`);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/assets.test.js` — Expected: FAIL (missing files).

- [ ] **Step 3: Implement `tools/build-assets.mjs`**

Node ≥ 18 global `fetch`; write to `tools/cache/<source-basename>`; skip download if cached file exists and is > 0 bytes. Sharp pipeline per the table above (`resize(w, h)` + `jpeg({quality: 82})` for downscales; `copyFile`/raw write for verbatim). After writing, re-verify every `texturePath()` output exists and matches expected dimensions; print per-set MB totals; `process.exit(1)` on any mismatch.

- [ ] **Step 4: Run the build**

Run: `npm run build:assets` — Expected: downloads ~35 MB of sources, prints totals (full ≈ 23–25 MB, mobile ≈ 8–10 MB), exit 0. (Measured 2026-12-18: `8k_sun.jpg` 3.5 MB, `8k_jupiter.jpg` 3.0 MB, `8k_earth_clouds.jpg` 11.6 MB, ring strip 64 KB — if a source URL 404s, re-check the catalog page `https://www.solarsystemscope.com/textures/` before anything else.)

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test tests/assets.test.js` — Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: asset pipeline — two texture sets from Solar System Scope"
```

---
### Task 4: Pure simulation math (`js/sim.js`)

**Files:**
- Create: `js/sim.js`, `tests/sim.test.js`

**Interfaces:**
- Consumes: `SCALE` from `js/data.js`.
- Produces (pure — no three.js, no DOM):
  - `orbitPosition(body, simDays, out)` → `out = {x, y, z}`. Formula: `a = 2π·simDays/periodDays + phase0`; in-plane point `(d·cos a, 0, d·sin a)`; then inclination about X: `i = inclinationDeg·π/180`, `y = −z₀·sin i`, `z = z₀·cos i` where `z₀ = d·sin a`, `x = d·cos a`. For the Moon, distance is relative to its parent — the caller composes (T7).
  - `orbitLinePoints(body, segments = 128)` → flat `Float64Array` of XYZ triples over one full orbit.
  - `beltPlacement(count, seed)` → array of `{radius, angle, y, scale, rot}`; radius ∈ [41.9, 48.1]; `y` ∈ [−0.5, 0.5]; `scale` ∈ [0.02, 0.09]; deterministic per seed (mulberry32 PRNG).
  - `easeInOutCubic(t)` → clamped to [0,1]; f(0)=0, f(0.5)=0.5, f(1)=1.
  - `createSimClock({ now })` → `{ tick(), reset() }`. `tick()` reads `now()` (ms), computes raw dt seconds, clamps to `SCALE.maxDtSeconds`, returns `dt·SCALE.timeScaleDaysPerSecond` (simulation Earth-days elapsed).
  - `temperatureToRGB(kelvin)` → `[r, g, b]` each 0..1 (standard blackbody approximation).

- [ ] **Step 1: Write the failing test**

`tests/sim.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/sim.test.js` — Expected: FAIL `Cannot find module '../js/sim.js'`.

- [ ] **Step 3: Implement `js/sim.js`**

Exactly the formulas in Interfaces. `createSimClock` keeps `lastMs` internally (initialized on first `tick()`/`reset()` so the first delta is ~0). mulberry32 for `beltPlacement`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/sim.test.js` — Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add js/sim.js tests/sim.test.js && git commit -m "feat: pure simulation math — orbits, belt, easing, clock, colors"
```

---

### Task 5: Device & quality (`js/quality.js`)

**Files:**
- Create: `js/quality.js`, `tests/quality.test.js`

**Interfaces:**
- Consumes: nothing (standalone).
- Produces (pure — no three.js, no top-level DOM):
  - `parseOverrides(search)` — `search` is a `URLSearchParams`-like (anything with `.get`). Returns `{texSet?, tier?, idleSeconds?, texfail?, fallback?}`: `?tex=` ∈ {full, mobile}; `?quality=` ∈ {high, med, low}; `?idle=` finite > 0; `?texfail=` non-empty string; `?fallback=1`. Invalid/absent → key omitted.
  - `detectProfile(env)` — `env = {coarsePointer?, innerWidth?, deviceMemory?, hardwareConcurrency?}` (any may be undefined). Returns `{texSet, tier}`: `texSet = innerWidth < 900 ? 'mobile' : 'full'`; `tier = (coarsePointer || innerWidth < 768 || deviceMemory <= 4 || hardwareConcurrency <= 4) ? 'medium' : 'high'`; undefined numerics never trigger their rule.
  - `applyOverrides(profile, overrides)` → merged `{texSet, tier}` (override wins; `quality=med|low|high` maps to tier; `tex` maps to texSet).
  - `createWatchdog({ onTier })` → `{ sample(fps, dtSeconds), tier, forceTier(t) }`: 3 consecutive samples < 45 → step down (high→medium→low); 10 accumulated seconds of samples > 58 → step up one level; bounds clamp; `onTier(newTier, oldTier)` only on change. `forceTier` sets tier without firing onTier (used by overrides at boot).

- [ ] **Step 1: Write the failing test**

`tests/quality.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOverrides, detectProfile, applyOverrides, createWatchdog } from '../js/quality.js';

test('detectProfile table', () => {
  assert.deepEqual(detectProfile({ coarsePointer: false, innerWidth: 1920 }), { texSet: 'full', tier: 'high' });
  assert.deepEqual(detectProfile({ coarsePointer: true, innerWidth: 390 }), { texSet: 'mobile', tier: 'medium' });
  assert.deepEqual(detectProfile({ innerWidth: 1024, deviceMemory: 4 }), { texSet: 'full', tier: 'medium' });
  assert.deepEqual(detectProfile({ innerWidth: 1440, hardwareConcurrency: 8 }), { texSet: 'full', tier: 'high' });
  assert.deepEqual(detectProfile({ coarsePointer: true, innerWidth: 800, deviceMemory: 8, hardwareConcurrency: 8 }), { texSet: 'full', tier: 'medium' });
  assert.deepEqual(detectProfile({}), { texSet: 'full', tier: 'high' }); // undefined numerics don't trigger
});

test('parseOverrides valid + invalid', () => {
  const q = new URLSearchParams('tex=mobile&quality=low&idle=2&texfail=earth_daymap&fallback=1');
  assert.deepEqual(parseOverrides(q), { texSet: 'mobile', tier: 'low', idleSeconds: 2, texfail: 'earth_daymap', fallback: true });
  const bad = new URLSearchParams('quality=bogus&tex=nope&idle=abc');
  assert.deepEqual(parseOverrides(bad), {});
});

test('applyOverrides: overrides win', () => {
  const p = detectProfile({ coarsePointer: true, innerWidth: 390 });
  assert.deepEqual(applyOverrides(p, parseOverrides(new URLSearchParams('tex=full&quality=high'))), { texSet: 'full', tier: 'high' });
  assert.deepEqual(applyOverrides(p, {}), p);
});

test('watchdog: downgrade after 3 low samples, upgrade after 10s high', () => {
  const seen = [];
  const w = createWatchdog({ onTier: (n, o) => seen.push([o, n]) });
  assert.equal(w.tier, 'high');
  w.sample(40, 1); w.sample(40, 1); w.sample(40, 1);
  assert.equal(w.tier, 'medium');
  w.sample(40, 1); w.sample(40, 1); w.sample(40, 1);
  assert.equal(w.tier, 'low');
  w.sample(40, 1); // stays low
  assert.equal(w.tier, 'low');
  for (let i = 0; i < 10; i++) w.sample(60, 1);
  assert.equal(w.tier, 'medium');
  for (let i = 0; i < 10; i++) w.sample(60, 1);
  assert.equal(w.tier, 'high');
  assert.deepEqual(seen, [['high', 'medium'], ['medium', 'low'], ['low', 'medium'], ['medium', 'high']]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/quality.test.js` — Expected: FAIL `Cannot find module '../js/quality.js'`.

- [ ] **Step 3: Implement `js/quality.js`**

Exactly per Interfaces. Watchdog internals: `lowStreak` counter (reset by any sample ≥ 45), `highAccum` seconds (reset by any sample ≤ 58). Step order arrays `['high','medium','low']`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/quality.test.js` — Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add js/quality.js tests/quality.test.js && git commit -m "feat: device profile, overrides, and quality watchdog"
```

---

### Task 6: Scene core, sky, sun (`js/scene.js`, `js/starfield.js`, `js/sun.js` + main wiring)

**Files:**
- Create: `js/scene.js`, `js/starfield.js`, `js/sun.js`
- Modify: `js/main.js` (replace placeholder with real scene), `tests/smoke.test.js` (add assertions)

**Interfaces:**
- Consumes: `js/data.js` (SCALE, BODIES, texturePath, COPY), `js/sim.js` (temperatureToRGB), `js/quality.js` (profile from main).
- Produces:
  - `scene.js`:
    - `loadTexture(logicalName, texSet, { forceFail } = {}) → Promise<THREE.Texture>` — loads `texturePath()`; sets `colorSpace = THREE.SRGBColorSpace` for color maps (all except `ring_alpha`, `earth_specular`, `earth_normal`); anisotropy `min(4, renderer.capabilities.getMaxAnisotropy())`; rejects immediately when `forceFail === logicalName` (the `?texfail` test hook).
    - `createSceneRoot({ canvas, profile, overrides }) → { renderer, scene, camera, controls, resize(), render() }` — renderer: antialias, `ACESFilmicToneMapping`, pixel ratio `min(devicePixelRatio, tierCap, mobileCap)` (tier caps 1.75/1.25/1.0; mobile profile caps 1.5). Camera: fov/near/far from SCALE, initial position (0, 45, 120) looking at origin (director takes over in T9). OrbitControls: enableDamping, enablePan false, minDistance 2, maxDistance 400, rotateSpeed 0.5. Lights: `PointLight(0xfff4e6, 3, 0, 0)` (decay 0 — compressed scale) at origin + `AmbientLight(0x334466, 0.25)`.
    - `makeSkybox(texture)` → BackSide sphere radius `SCALE.skyboxRadius`, `MeshBasicMaterial({ map, side: THREE.BackSide, depthWrite: false })`; returns the mesh (drift handled by starfield).
  - `starfield.js`: `createStarfield({ scene, tier, texSet, skybox }) → { update(dtSeconds), setTier(tier), driftSpeed }` — point stars: counts `{high: 8000, medium: 5000, low: 3000}`, positions on shell radius 900–1800, sizes/brightnesses varied, colors via `temperatureToRGB(random 2500–12000)`, custom ShaderMaterial twinkle (per-star phase attribute, subtle amplitude), additive blending, depthWrite false. Meteors: pool of 3 thin additive streak planes, each firing at a random interval 20–60 s (tier low: none), crossing the shell over ~0.8 s. `update()` also slowly rotates `skybox` (drift) and advances twinkle/meteor uniforms.
  - `sun.js`: `createSun({ scene, texSet }) → { group, update(dtSeconds) }` — sphere radius `BODIES.sun.radius` (64×48 segments) with ShaderMaterial: sun map modulated by animated 3–4-octave FBM granulation (uv scroll, warm color ramp), limb darkening via `dot(N, V)`, subtle brightness flicker; fully emissive (unlit). Corona: 2–3 additive billboard sprites (radial-gradient shader) with gentle scale pulse; brightness above bloom threshold. `update()` advances time uniform + slow surface rotation.
- `js/main.js` upgrade: boot order — parse overrides → `detectProfile(navigator-ish env)` → `applyOverrides` → build scene root → `Promise.all([loadTexture('milkyway'), loadTexture('sun'), …])` with `THREE.DefaultLoadingManager` onProgress (loader UI arrives T10) → `makeSkybox` + `createStarfield` + `createSun` → `window.solarSystem.getState()` now returns real `{fps, tier, texSet, mode, focus, simDays, bodyCount: 1, postfx: false}`; `ready` resolves after first rendered frame.
- Smoke additions (append to `tests/smoke.test.js`):

```js
test('real scene: sun + sky render, mobile set override works', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await new Promise(r => setTimeout(r, 2000));
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.equal(st.bodyCount, 1);
  assert.equal(st.texSet, 'full');
  assert.ok(page.errors.length === 0, page.errors.join('\n'));
  await page.close();

  const page2 = await newPage(browser);
  await page2.goto(`${srv.origin}/index.html?tex=mobile`);
  await page2.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st2 = await page2.evaluate(() => window.solarSystem.getState());
  assert.equal(st2.texSet, 'mobile');
  assert.equal(page2.errors.length, 0, page2.errors.join('\n'));
  await page2.close();
});
```

- [ ] **Step 1: Add the smoke tests, run them, verify they fail**

Run: `node --test tests/smoke.test.js` — Expected: FAIL (`bodyCount` still 0 / `texSet` hardcoded / missing modules).

- [ ] **Step 2: Implement `js/scene.js`**

Per Interfaces. Keep DOM-free at top level; all three.js usage inside functions.

- [ ] **Step 3: Implement `js/starfield.js` and `js/sun.js`**

Per Interfaces. GLSL lives in template strings in these files; shader tuning is builder's discretion — the smoke test's zero-console-error assertion is the compile check.

- [ ] **Step 4: Upgrade `js/main.js`**

Boot per Interfaces; keep the T1 guard (old-browser message) and debug overlay (now with real tier/texSet/bodyCount).

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test tests/` — Expected: smoke PASS (both tests), pure suites still PASS.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: scene core, milky way skybox, starfield, sun shader"
```

---

### Task 7: Planets, rings, belt, orbit lines (`planets.js`, `rings.js`, `belt.js`, `orbits.js` + wiring)

**Files:**
- Create: `js/planets.js`, `js/rings.js`, `js/belt.js`, `js/orbits.js`
- Modify: `js/main.js` (build all bodies + belt + orbit lines; swap inline dt clamp for `createSimClock`), `tests/smoke.test.js` (add assertions)

**Interfaces:**
- Consumes: `js/data.js` (BODIES, PLANET_ORDER, texturePath), `js/sim.js` (orbitPosition, beltPlacement, createSimClock), `js/scene.js` (loadTexture, createSceneRoot), profile `{tier, texSet}`.
- Produces:
  - `planets.js`: `createBodies({ scene, texSet, tier, camera }) → { group, bodies: Map<name, { object3D, update(dtSeconds, simDays) }>, getPosition(name, out), hitTargets }`
    - Per body: position each frame via `orbitPosition` (Moon = Earth position + its relative offset); spin on an inner node (`rotation.y += 2π·dt/periodSeconds × (retrograde ? −1 : 1)`); axial tilt on the outer node.
    - Surface ShaderMaterial (all kinds): day map + soft day/night terminator (`smoothstep` on `dot(N, sunDir)`); Earth additionally: night-side city lights (night map, emissive, masked by night factor), cloud shell (radius×1.01, own slow rotation ×1.15, alpha map), ocean specular (specular map, sun-aligned highlight masked to day side), normal-map relief. Gas/rocky: same base shader, no night/clouds/specular extras.
    - Atmosphere rim shell (when `atmosphere` non-null): radius×1.045 additive fresnel ShaderMaterial, tint `atmosphere.colorHex × strength`, brightest on sun-facing limb.
    - Fallback: any rejected `loadTexture` → deterministic procedural color+noise substitute for that map (seeded from the logical name) + one `console.warn` (never `console.error`).
    - `hitTargets`: invisible spheres (radius `max(body.radius × 2.2, 0.9)`, `userData.bodyName`) added to `group`, for T11 raycasting.
  - `rings.js`: `createRings({ texSet, planetRadius }) → { mesh, update() }` — `RingGeometry(planetRadius×1.24, planetRadius×2.27, 128, 1)` with remapped radial UVs; ShaderMaterial sampling `ring_alpha` (rgba strip): radial coordinate → u, translucency dimming on the back side, and **analytic planet shadow**: a ring fragment is darkened when the line toward the sun passes within `planetRadius` of the planet center (planet sits at the rings' group origin; sun at world origin).
  - `belt.js`: `createBelt({ count, seed = 1234 }) → { mesh, update(dtSeconds) }` — instanced irregular rocks (noise-displaced icosahedra, ≤ 4 geometry variants; count from tier `{high: 3000, medium: 2000, low: 1200}`), placement from `beltPlacement`, dark grey rough material, slow rotation (group-level + per-instance drift is acceptable; must not look rigid).
  - `orbits.js`: `createOrbitLines({ scene, labelRoot, bodies }) → { update(camera, simDays, showLabels) }` — one `THREE.Line` per planet from `orbitLinePoints(body, 256)`, `LineBasicMaterial` color `0x8899bb` opacity 0.18, faded by camera distance to that body; DOM labels (`<div class="orbit-label">`, text = displayName) in `labelRoot`, positioned each frame by projecting body world position; visible only when `showLabels` and camera distance < 60 and in front of camera.
- `js/main.js`: instantiate all of the above with tier counts; sim time now from `createSimClock`; `getState().bodyCount` = 10 (sun + 8 planets + moon); `bodies.getPosition` stored for T9.
- Smoke additions:

```js
test('all bodies render', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await page.waitForFunction('window.solarSystem.getState().bodyCount === 10', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('failed texture falls back without errors', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?texfail=earth_daymap`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await new Promise(r => setTimeout(r, 1500));
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.equal(st.bodyCount, 10);
  assert.equal(page.errors.length, 0, page.errors.join('\n')); // fallback warns, never errors
  await page.close();
});
```

- [ ] **Step 1: Add the smoke tests, run them, verify they fail**

Run: `node --test tests/smoke.test.js` — Expected: FAIL (`bodyCount` !== 10 / missing modules).

- [ ] **Step 2: Implement `js/planets.js`**

Per Interfaces. Shader bodies are builder-written GLSL; pinned requirements: terminator softness, Earth extras all present, atmosphere shells, fallback path, hit spheres.

- [ ] **Step 3: Implement `js/rings.js`, `js/belt.js`, `js/orbits.js`**

Per Interfaces. Ring shadow math per the analytic description above.

- [ ] **Step 4: Upgrade `js/main.js`**

Wire everything; replace the inline dt clamp with `createSimClock` (tick per frame, accumulate `simDays` for `getState()`).

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test tests/` — Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: planets, atmospheres, rings, belt, orbit lines, labels"
```

---

### Task 8: Post-processing (`js/postfx.js`)

**Files:**
- Create: `js/postfx.js`
- Modify: `js/main.js` (route rendering through composer), `tests/smoke.test.js` (add assertion)

**Interfaces:**
- Consumes: `{renderer, scene, camera}` from scene root; `{tier, texSet}` profile; vendored addons (`EffectComposer`, `RenderPass`, `ShaderPass`, `UnrealBloomPass`, `OutputPass`).
- Produces: `createPostFX({ renderer, scene, camera, tier, mobile }) → { render(dtSeconds), setTier(tier), setSize(w, h), dispose(), enabled }`
  - Chain: RenderPass → UnrealBloomPass (threshold 0.85, strength 0.55, radius 0.4 at high; resolution scale by tier `{high: 0.5, medium: 0.35, low: 0.25}` of canvas size; strength may be tuned — pinned requirement: only sun/corona/bright stars bloom) → ShaderPass (custom grain + vignette: uniforms `time`, `grainAmount`, `vignetteAmount`; grain 0.035 / vignette 0.28 at high; **grainAmount 0 when `mobile`** regardless of tier) → OutputPass.
  - `setTier` adjusts bloom resolution/strength + grain; `enabled` false only if composer construction throws (then main falls back to plain `renderer.render`, `console.warn` once).
- `js/main.js`: create postfx after scene build; render loop calls `postfx.render(dt)` when `enabled`; `getState().postfx` = boolean; resize calls `postfx.setSize`.
- Smoke addition:

```js
test('low quality override renders without errors', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?quality=low`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.equal(st.tier, 'low');
  assert.equal(st.postfx, true);
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});
```

- [ ] **Step 1: Add the smoke test, run it, verify it fails**

Run: `node --test tests/smoke.test.js` — Expected: FAIL (`postfx` missing/false).

- [ ] **Step 2: Implement `js/postfx.js` + main wiring**

Per Interfaces.

- [ ] **Step 3: Run tests to verify they pass**

Run: `node --test tests/` — Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: bloom + grain/vignette post-processing with tier control"
```

---

### Task 9: Director (`js/director.js`) — pure attract-tour state machine

**Files:**
- Create: `js/director.js`, `tests/director.test.js`
- Modify: `js/main.js` (feed camera, apply desired goals, expose `flyTo`), `tests/smoke.test.js` (add assertion)

**Interfaces:**
- Consumes: `js/sim.js` (`easeInOutCubic`), `js/data.js` (`SCALE.flySeconds`, `SCALE.idleSeconds`). Pure — no three.js, no DOM.
- Produces:
  - `SHOTS` — 12 entries in tour order: `{id, body, dwell, travel, cam, card, drift?}`.
    1. `establishing` — body null, `cam {pos:[0,55,120], target:[0,0,0]}`, dwell 8, travel 4, card false.
    2. `sun` — body 'sun', `cam {offset:[16,3,12]}`, dwell 10, travel 4, card true.
    3. `mercury` — offset [1.2,0.4,1.6], dwell 8, travel 3, card true.
    4. `venus` — offset [2.2,0.6,2.6], dwell 10, travel 3, card true.
    5. `earth` — offset [3.2,0.8,3.8], dwell 14, travel 4, card true.
    6. `mars` — offset [1.6,0.5,2.0], dwell 9, travel 3, card true.
    7. `belt` — body null, `cam {pos:[45,3,8], target:[45,0,0]}`, dwell 8, travel 4, card false.
    8. `jupiter` — offset [9,2,10], dwell 12, travel 4, card true.
    9. `saturn` — offset [10,4,12], dwell 20, travel 5, card true, `drift: 0.05` (rad/s slow orbit around body).
    10. `uranus` — offset [5,1.5,6], dwell 9, travel 4, card true.
    11. `neptune` — offset [5,1.5,6], dwell 9, travel 4, card true.
    12. `wide` — body null, `cam {pos:[0,90,220], target:[0,0,0]}`, dwell 10, travel 6, card false. Then loops to shot 1.
  - `createDirector({ getBodyPosition(name, out), getCameraPosition(out), idleSeconds = SCALE.idleSeconds, onEvent })` → `{ update(dtSeconds, hadInput) → shouldApply, desiredCamera(outPos, outTarget), state, setCameraPosition(vec3like), flyTo(name), setFocus(name|null), mode }`
    - `state = { mode: 'intro'|'tour'|'free'|'flyto', shotIndex, phase: 'travel'|'dwell', phaseT, idleTimer, focus, justTookOver }`.
    - Boot: mode 'intro' — the tour plays from shot 0 immediately (no idle wait).
    - Tour: travel phase eases camera from the shot-entry position to the shot anchor (`bodyPos + offset`, or fixed `cam.pos` for null-body shots) over `travel` seconds using `easeInOutCubic`, anchor tracking body motion meanwhile; dwell phase holds the anchor (plus `drift` rotation around the body when set); at dwell end → next shot (wrap 12→1); `onEvent('shot', shot)` fires on each shot start.
    - `hadInput` → mode 'free', `idleTimer = 0`, `justTookOver = true` for that update (returns `shouldApply = false` so main keeps the current camera — **no snap**).
    - Free: `idleTimer` accumulates; at `idleSeconds` → resume: nearest shot = argmin over shots of distance(current camera pos, shot anchor at current time) — needs `setCameraPosition` fed by main each frame; mode 'tour'.
    - `flyTo(name)`: mode 'flyto', `focus = name`; eases from current camera over `SCALE.flySeconds` (2 s) to `bodyPos + dir·(radius×6)` where `dir` = current camera→body direction preserved; on arrival → mode 'free' with `focus` retained (camera tracks the body). `hadInput` during flyto → mode 'free', focus kept. `setFocus(null)` releases tracking.
    - `desiredCamera(outPos, outTarget)` writes the current goal (pos + lookAt target); main applies it only when `shouldApply`.
- `js/main.js` wiring per frame: `director.setCameraPosition(camera.position)` → `const apply = director.update(dt, hadInput)` → if `apply`: `camera.position.copy(outPos)`, `controls.target.copy(outTarget)`; `controls.enabled = (mode === 'free')` (tour/flyto driven by director); pointer/controls interaction sets `hadInput` for that frame; the injected `getBodyPosition` must resolve every name referenced by `SHOTS` — planets and moon via `bodies.getPosition` (moon composed with Earth per T7), `'sun'` → world origin; `showLabels` passed to `orbits.update` is `director.mode === 'free'`; `window.solarSystem.flyTo = name => director.flyTo(name)`; `getState()` gains real `mode`/`focus`; `?idle=` override passes `idleSeconds`.
- Smoke addition:

```js
test('intro tour runs and input takes over', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?idle=1`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st0 = await page.evaluate(() => window.solarSystem.getState());
  assert.ok(['intro', 'tour'].includes(st0.mode), st0.mode);
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(700, 380);
  await page.mouse.up();
  await page.waitForFunction('window.solarSystem.getState().mode === "free"', { timeout: 5000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});
```

- [ ] **Step 1: Write the failing unit tests**

`tests/director.test.js` — harness: fake `getBodyPosition(name, out)` returning deterministic pseudo-positions (e.g. from a fixed table per body), fake `setCameraPosition` values, `onEvent` recorder, small `idleSeconds` (0.05) for speed. Cases:
1. **boots into intro tour**: fresh director → `mode === 'intro'`; driving `update(0.016, false)` past shot 0 travel+dwell fires `onEvent('shot', …)` in SHOTS order.
2. **loop wraps**: drive ≥ 12 shot boundaries → first id recurs after last.
3. **takeover has no snap**: during tour, `update(0.016, true)` returns `shouldApply === false`, `mode === 'free'`, `state.justTookOver === true`; next plain update returns true again.
4. **idle resumes tour**: after takeover, `update(0.02, false)` ×4 with idleSeconds 0.05 → mode back to 'tour', resumed at the shot whose anchor is nearest the current camera position.
5. **flyTo**: `flyTo('saturn')` → mode 'flyto'; advance ≥ 2 s of updates → mode 'free', `focus === 'saturn'`; `desiredCamera` target ≈ `getBodyPosition('saturn')`; camera pos distance to body ≈ `radius×6` (±10%).
6. **easing continuity**: travel phase positions interpolate monotonically from entry to anchor (sample ≥ 20 frames, assert no position jump > 2× per-frame max step).

Run: `node --test tests/director.test.js` — Expected: FAIL `Cannot find module '../js/director.js'`.

- [ ] **Step 2: Implement `js/director.js`**

Per Interfaces. Keep it allocation-free in `update`/`desiredCamera` (reuse internal scratch objects).

- [ ] **Step 3: Run unit tests to verify they pass**

Run: `node --test tests/director.test.js` — Expected: PASS (6 tests).

- [ ] **Step 4: Add the smoke test, wire main.js, run all tests**

Run: `node --test tests/` — Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: attract-mode director with idle tour, takeover, fly-to"
```

---

### Task 10: UI layer (`js/ui.js`, full `css/style.css`, markup)

**Files:**
- Create: `js/ui.js`
- Modify: `css/style.css` (complete styling), `index.html` (UI root already exists; keep import map/canvas), `js/main.js` (wire ui + director events), `tests/smoke.test.js` (add assertions)

**Interfaces:**
- Consumes: `js/data.js` (`COPY`, `buildCardData`), profile/env from main.
- Produces:
  - Pure export: `shouldShowFallback({ webgl2, importmap }) → boolean` — true if either is false. (Module top-level stays DOM-free so node can import it.)
  - `initUI({ root, copy }) → { setLoading(p), hideLoader(), showTitleCard(cardData|null), hideTitleCard(), showInfoCard(name), hideInfoCard(), setHint('touch'|'mouse'), setCursorIdle(bool), showResume(), hideResume(), showFallback() }` — builds DOM inside `#ui`: loader overlay (title + thin progress bar, `COPY.ui.loader`), title card (bottom-left: large displayName, epithet, blurb, stat chips), info card (side panel on wide screens; **bottom sheet** under 700 px), hint pill (bottom-center, text per `setHint`, auto-fades after ~6 s), credits line (bottom-right, exact attribution string), resume overlay (`COPY.ui.resume`, used by T11), fallback card (`COPY.ui.oldBrowser`, full-screen polite message).
  - CSS pins (asserted by smoke): `#scene { touch-action: none }`; body/app height uses the pair `height: 100vh; height: 100dvh;`; type scale via `clamp()` (planet name ≥ 48 px at 1080p, ≥ 28 px at 375 px); bottom-sheet media query `@media (max-width: 700px)`; `body.idle { cursor: none }`; `.orbit-label` styling; cards animate opacity/transform ~400 ms.
- `js/main.js` wiring: loading progress → `setLoading`, first frame → `hideLoader`; `director.onEvent('shot')` → `showTitleCard(buildCardData(shot.body))` when `shot.card` else `hideTitleCard()`; fly-to/focus changes → `showInfoCard(name)` / `hideInfoCard()`; pointer-coarse detection → `setHint('touch'|'mouse')`; no input 3 s → `setCursorIdle(true)`; `overrides.fallback || !shouldShowFallback(env)` → `showFallback()` and skip 3D init entirely.
- Smoke additions:

```js
test('loader hides, hint + credits visible', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForSelector('#loader:not([hidden])', { timeout: 10000 }).catch(() => {});
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await page.waitForFunction('document.querySelector("#loader")?.hidden === true', { timeout: 5000 });
  const credits = await page.$eval('#credits', el => el.textContent);
  assert.match(credits, /Solar System Scope/);
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('flyTo shows info card', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await page.evaluate(() => window.solarSystem.flyTo('mars'));
  await page.waitForFunction('document.querySelector("#info-card")?.textContent.includes("Mars")', { timeout: 8000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('fallback card via ?fallback=1', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?fallback=1`);
  await page.waitForFunction('document.querySelector("#fallback") && !document.querySelector("#fallback").hidden', { timeout: 10000 });
  await page.close();
});

test('phone-ergonomics static assertions', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(css, /touch-action:\s*none/);
  assert.match(css, /100dvh/);
  assert.match(css, /clamp\(/);
  assert.match(html, /viewport-fit=cover/);
});
```

- [ ] **Step 1: Add the smoke tests, run them, verify they fail**

Run: `node --test tests/smoke.test.js` — Expected: FAIL (no `#loader`/`#credits`/`#info-card`/`#fallback`).

- [ ] **Step 2: Implement `js/ui.js` + complete `css/style.css` + main wiring**

Per Interfaces. All copy from `COPY` (no hardcoded strings in ui.js).

- [ ] **Step 3: Run tests to verify they pass**

Run: `node --test tests/` — Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: loader, cards, hint, credits, fallback UI with responsive styles"
```

---

### Task 11: Integration hardening, test API, README, final suite

**Files:**
- Create: `tests/integration.test.js`, `README.md`
- Modify: `js/main.js` (pointer input, context-loss recovery, final `window.solarSystem` API)

**Interfaces:**
- Consumes: everything from T1–T10.
- Produces:
  - **Pointer input (main.js)**: pointer events on the renderer canvas — raycast against `hitTargets` (from T7): hover with `(pointer: fine)` brightens the body's `.orbit-label` + sets canvas cursor pointer; click/tap (pointer travel < 6 px, duration < 400 ms) on a body → `director.flyTo(name)` + `ui.showInfoCard(name)`; tap on empty space or `Esc` → `director.setFocus(null)` + `ui.hideInfoCard()`. `controls.enabled` stays as T9 defined it (free mode only).
  - **Context-loss recovery (main.js)**: `webglcontextlost` → `preventDefault()` + `ui.showResume()`; `webglcontextrestored` → re-run the idempotent boot sequence; if restoration does not complete within 5 s of loss → `location.reload()` (silent). `ui.hideResume()` after first rendered frame post-restore.
  - **Final `window.solarSystem`**: `{ ready: Promise, getState(), flyTo(name), version }`; `getState() → { fps, tier, texSet, mode, focus, simDays, bodyCount, postfx }`.
  - `tests/integration.test.js` — self-contained puppeteer file (own `startServer`/browser setup; do NOT import from smoke.test.js to avoid re-running its tests):

```js
test('context loss recovers to a rendered scene', async () => {
  // goto page, wait ready
  await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    window.__ext = gl.getExtension('WEBGL_lose_context');
    window.__ext.loseContext();
  });
  await new Promise(r => setTimeout(r, 1000));
  // assert resume overlay visible (#resume not hidden)
  await page.evaluate(() => window.__ext.restoreContext());
  await page.waitForFunction('window.solarSystem.getState().bodyCount === 10 && document.querySelector("#resume").hidden', { timeout: 15000 });
  assert.equal(errors.length, 0);
});

test('tap a planet flies to it', async () => {
  // goto page, wait ready; compute screen position of a body via
  // window.solarSystem.getState() helper OR simply click center-ish on
  // jupiter after flyTo-free camera; simplest deterministic path:
  await page.evaluate(() => window.solarSystem.flyTo('venus'));
  await page.waitForFunction('window.solarSystem.getState().focus === "venus"', { timeout: 8000 });
  // then tap empty space (corner pixel) → focus null
  await page.mouse.click(5, 5);
  await page.waitForFunction('window.solarSystem.getState().focus === null', { timeout: 5000 });
});

test('60 s soak: stable fps, bounded heap growth, zero errors', async () => {
  // goto ?debug=1, wait ready; record performance.memory.usedJSHeapSize;
  // run 60 s (headless swiftshader is slow — assert fps > 5 average, not 20);
  // at end: heap growth < 30 MB, bodyCount === 10, errors === [].
});
```

(The three test bodies above pin the assertions; write them out fully with the same harness helpers as smoke.test.js. Soak fps threshold: 5 average under SwiftShader software rendering; the real-hardware target (60/30 fps) is verified by the owner, checklist below.)

- [ ] **Step 1: Write `tests/integration.test.js` (failing), run it**

Run: `node --test tests/integration.test.js` — Expected: FAIL (no resume overlay, `focus` not released on empty tap, API incomplete).

- [ ] **Step 2: Implement pointer input, context-loss recovery, final API in `js/main.js`**

Per Interfaces. Boot must be idempotent (restore path re-runs it safely: dispose old renderer resources first).

- [ ] **Step 3: Run integration tests to verify they pass**

Run: `node --test tests/integration.test.js` — Expected: PASS (3 tests).

- [ ] **Step 4: Write `README.md`**

Sections: what it is (one paragraph + attribution string verbatim); Quick start (`npm run serve` → http://localhost:8080, or `python3 -m http.server 8080`; why `file://` fails); regenerating assets (`npm i && npm run build:assets`, needs network once); online hosting (any static host — GitHub Pages/Netlify/S3; suggest long cache headers for `assets/` + `vendor/`; revisits hit browser cache); museum kiosk (Chromium `--kiosk --app=http://localhost:8080`, auto-restart suggestion, GPU-acceleration check, offline option: copy the folder + serve locally — nothing else needed); debug flags table (`?debug=1`, `?tex=full|mobile`, `?quality=high|med|low`, `?idle=<s>`, `?texfail=<name>`, `?fallback=1`); tuning knobs (distances/speeds/copy → `js/data.js`; tour shots → `SHOTS` in `js/director.js`; quality tiers → `js/quality.js`; counts → `js/starfield.js`/`js/belt.js`); tests (`npm test`).

- [ ] **Step 5: Full suite + owner handoff checklist**

Run: `npm test` — Expected: ALL PASS (data, assets, sim, quality, director, smoke, integration).
Then serve locally and confirm manually: tour runs, tap-fly works on a phone-sized viewport (Chrome device toolbar), no console errors. Report to the owner with the DESIGN.md "Verification plan" manual items that need their machine (real phone, museum screen, 1-hour unattended run).

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: input, context-loss recovery, README, final verification suite"
```

---

## Execution notes

- Tasks are sequential; each ends green (`node --test tests/`) and committed.
- Pure suites (T2, T4, T5, T9 units) run in milliseconds; smoke/integration suites launch Chrome with SwiftShader — keep them in separate files so `node --test` parallelism doesn't double-launch browsers unnecessarily.
- If `npm view three version` picks a major that changes addon paths, adjust the vendored file list in T1 to match the package layout (paths above are the r150+ convention).
- All human-visible strings come from `COPY` in `js/data.js` — no hardcoded UI text elsewhere.
