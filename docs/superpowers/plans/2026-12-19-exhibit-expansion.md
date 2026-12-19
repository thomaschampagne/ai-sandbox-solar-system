# Exhibit expansion implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the exhibit's teaching depth and navigability (richer spec cards, a body selector, a selectable Sun), convert the toolchain to bun, rewrite the docs around the project's positioning, and deploy it live on GitHub Pages.

**Architecture:** All content changes are data-first: `js/data.js` stays the single source of truth (pure, node-importable), `js/ui.js` renders it, `js/main.js` wires behavior. The selector is one `<nav id="selector">` whose presentation switches between desktop rail and phone overlay panel via CSS media queries. The Sun becomes pickable with one extra invisible hit sphere in `planets.js`. Tests stay dual-runner (`node:test` imports run under both `node --test` and `bun test`).

**Tech Stack:** three.js r187 (vendored, no build step), vanilla ES modules, node:test + puppeteer smoke suites, bun 1.5.0 (toolchain), GitHub Actions (Pages deploy).

**Spec:** `docs/superpowers/specs/2026-12-19-exhibit-expansion-design.md` (binding; includes controller rulings: title cards keep 2–3 `keyStats`, Sun pick-sphere capped at 10 units).

## Global Constraints

- `DESIGN.md` stays binding for everything it covers; human-visible copy lives only in `js/data.js` `COPY` (no strings in ui.js/main.js).
- Body set is fixed at 10 (Sun + 8 planets + Moon); Pluto is out by owner ruling — no new bodies.
- Bloom constants in `js/postfx.js` (THRESHOLD 0.85, RADIUS 0.4, RES_SCALE, STRENGTH) are pinned by the T8 ruling — do not touch.
- The corona radial envelope in `js/sun.js` + `tests/corona.test.js` guards stay green.
- Frame loop stays allocation-free; UI change-detection stays gated (no per-frame DOM writes).
- `#ui` children stay `pointer-events: none` **except the selector's own controls** (first sanctioned exception; header comments in `css/style.css` and `js/ui.js` must be updated to say so).
- Every runtime URL stays relative — the app must work under a GitHub Pages subpath.
- Tests pass under **both** `bun test tests/` and `node --test tests/`.
- Serve default port is **8181**.
- Attribution string stays verbatim everywhere (CC BY 4.0 Solar System Scope + three.js examples + three.js MIT).
- README positioning line, verbatim: `AI Basalt x Qwen4-35B-A3B-NVFP4 test project`.
- Any subagent dispatch is pinned to model `llamacpp/qwen4-35b-a3b`.
- Commit style: conventional commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`).

## Review Focus

Failure modes the spec implies but no single task's happy path exercises; each is pinned by a named test in the owning task:

1. **Selector click during the attract tour must take over the camera** — a visitor taps "Earth" mid-tour and the tour keeps dragging the camera away. Pinned: Task 3 smoke asserts row-click during intro/tour yields `focus === 'earth'` + info card.
2. **The Sun's hit sphere must not swallow taps in empty inner space** — a too-big sphere would contain Mercury's orbit (16) and turn misses into Sun fly-tos. Pinned: Task 2 numeric guard (`8 ≤ SUN_HIT_RADIUS < 16`). A screen-space negative tap test is deliberately rejected: under perspective, 2D midpoints between projections are ambiguous, so the guard pins the ruling where the constant lives.
3. **An 8-row info card must not overflow the viewport** on the phone bottom sheet or a short desktop window. Pinned: Task 1 CSS (`max-height` + `overflow-y: auto` on both form factors) + smoke computed-style assertions.
4. **Esc with the selector panel open must not surprise** — DESIGN.md pins Esc as camera takeover; an open overlay must consume the first Esc (close panel, camera untouched) or the pin is violated in the other direction. Pinned: Task 3 phone smoke.
5. **`bun install` must not silently skip puppeteer's Chromium postinstall** — tests would die at launch, not install. Pinned: Task 5 (`trustedDependencies` + full suite run under bun).

---

### Task 1: Richer specs — data, card rendering, phone scroll

**Files:**
- Modify: `js/data.js` (COPY.planets.* stats/keyStats, COPY.ui.hintText, `buildCardData`)
- Modify: `js/ui.js:62-87` (`renderCard` chips branch)
- Modify: `css/style.css` (.info-card desktop + ≤700px sheet)
- Modify: `tests/data.test.js`
- Modify: `tests/smoke.test.js` (extend `flyTo shows info card`; new title-card chips test)

**Interfaces:**
- Consumes: existing `COPY`, `buildCardData(name)`, `renderCard(card, data, {withFunFact})`.
- Produces: `COPY.planets.<body>.stats` — array of ≥8 `[label, value]` pairs, labels unique per body; `COPY.planets.<body>.keyStats` — 2–3 pairs, each pair present in `stats`; `buildCardData(name)` returns `{displayName, epithet, blurb, stats, keyStats, funFact, accentHex}`. Title cards render `keyStats` as chips; info cards render `stats` as rows.

- [ ] **Step 1: Write the failing data tests** — in `tests/data.test.js`, replace the `card data complete for all planets` test with a loop over **all ten bodies** (`['sun', ...PLANET_ORDER, 'moon']` — `PLANET_ORDER` is already imported): `stats.length >= 8`; labels unique within a body; `keyStats` length 2–3; every `keyStats` pair (label AND value) exists in `stats`. Keep the existing `buildCardData('sun')/('moon')/throws('pluto')` spot checks. Add one new test `hint copy covers every world`: `assert.equal(COPY.ui.hintText, 'Click any world to visit')`. (The `copy ui strings exist` key list is untouched here — Task 3 extends it.)

- [ ] **Step 2: Run RED** — `node --test tests/data.test.js`. Expected: FAIL (stats have 4 rows, no `keyStats`, hintText still old).

- [ ] **Step 3: Expand COPY in `js/data.js`** — exact pinned values (labels unique per body; `keyStats` = first three rows for planets, `Diameter/Mass/Age` for the Sun, `Diameter/Distance from Earth/Orbital period` for the Moon):

  | body | stats rows (label → value) |
  |---|---|
  | sun | Diameter → 1.39 million km · Mass → 1.989 × 10³⁰ kg · Surface gravity → 274 m/s² · Rotation → ~25–35 days · Temperature → 5,500 °C (surface) · Core temperature → ~15 million °C · Composition → 73% hydrogen, 25% helium · Age → 4.6 billion years |
  | mercury | Diameter → 4,879 km · Mass (⊕ = 1) → 0.055 · Surface gravity → 3.7 m/s² · Day length → 58.6 Earth days · Year length → 88 Earth days · Distance from Sun → 57.9 million km · Temperature → −173 to 427 °C · Moons → 0 |
  | venus | Diameter → 12,104 km · Mass (⊕ = 1) → 0.815 · Surface gravity → 8.7 m/s² · Day length → 243 Earth days · Year length → 224.7 Earth days · Distance from Sun → 108.2 million km · Temperature → 464 °C · Moons → 0 |
  | earth | Diameter → 12,742 km · Mass (⊕ = 1) → 1 · Surface gravity → 9.8 m/s² · Day length → 24.0 h · Year length → 365.25 days · Distance from Sun → 149.6 million km · Temperature → 15 °C · Moons → 1 |
  | mars | Diameter → 6,779 km · Mass (⊕ = 1) → 0.107 · Surface gravity → 3.7 m/s² · Day length → 24.6 h · Year length → 687 Earth days · Distance from Sun → 227.9 million km · Temperature → −63 °C · Moons → 2 |
  | jupiter | Diameter → 139,820 km · Mass (⊕ = 1) → 318 · Surface gravity → 24.8 m/s² · Day length → 9.9 h · Year length → 11.9 Earth years · Distance from Sun → 778.5 million km · Temperature → −110 °C · Moons → 95 |
  | saturn | Diameter → 116,460 km · Mass (⊕ = 1) → 95 · Surface gravity → 10.4 m/s² · Day length → 10.7 h · Year length → 29.4 Earth years · Distance from Sun → 1.43 billion km · Temperature → −140 °C · Moons → 146 |
  | uranus | Diameter → 50,724 km · Mass (⊕ = 1) → 14.5 · Surface gravity → 8.7 m/s² · Day length → 17.2 h · Year length → 84 Earth years · Distance from Sun → 2.87 billion km · Temperature → −195 °C · Moons → 28 |
  | neptune | Diameter → 49,244 km · Mass (⊕ = 1) → 17 · Surface gravity → 11.2 m/s² · Day length → 16.1 h · Year length → 164.8 Earth years · Distance from Sun → 4.5 billion km · Temperature → −200 °C · Moons → 16 |
  | moon | Diameter → 3,474 km · Mass (⊕ = 1) → 0.0123 · Surface gravity → 1.62 m/s² · Day length → 29.5 Earth days · Orbital period → 27.3 days · Distance from Earth → 384,400 km · Temperature → −173 to 127 °C · Orbital speed → 1.02 km/s |

  Moon-count caveat: defaults above (Jupiter 95, Saturn 146, Uranus 28, Neptune 16) were current at plan time — verify against a current NASA fact sheet while implementing; if a count moved, update the value (tests only pin structure). Also: `COPY.ui.hintText` → `'Click any world to visit'` (hintTouch unchanged); `buildCardData` return gains `keyStats: copy.keyStats`.

- [ ] **Step 4: Run data tests GREEN** — `node --test tests/data.test.js`. Expected: PASS.

- [ ] **Step 5: Write the failing render tests** — in `tests/smoke.test.js`: (a) extend `flyTo shows info card` — after the info-card wait, assert `document.querySelectorAll('#info-card .card-rows dt').length >= 8` and `getComputedStyle(document.querySelector('#info-card')).overflowY === 'auto'`; (b) new test `title card keeps 2–3 key-stat chips`: `page.goto(origin/index.html)`, wait ready, `waitForFunction("document.querySelector('#title-card')?.classList.contains('visible')", {timeout: 45000})` (the tour's Sun shot arrives ~12–26 s in), then assert `#title-card .chip` count is 2 or 3 and the first `.chip-label` text is `Diameter`.

- [ ] **Step 6: Run RED** — `node --test tests/smoke.test.js`. Expected: the extended `flyTo shows info card` FAILS on its `overflowY === 'auto'` assertion (the ≥8-row assertion already passes — Step 3 grew `stats`), and `title card keeps 2–3 key-stat chips` FAILS (chips still iterate `stats` → 8 chips). Both go green only after Step 7.

- [ ] **Step 7: Implement rendering + CSS** — `js/ui.js` `renderCard`: the `withFunFact: false` (chips) branch iterates `data.keyStats` instead of `data.stats`; the info branch keeps `data.stats`. Update the ui.js header comment (lines ~11–19) and the `css/style.css` header comment (lines ~16–19) to record the selector exception arriving in Task 3 — this step only changes the chips source. `css/style.css`: add `max-height: calc(100dvh - 48px); overflow-y: auto;` to the desktop `.info-card` rule (line ~239) and `max-height: 72dvh; overflow-y: auto;` inside the `@media (max-width: 700px)` `.info-card` block (line ~400).

- [ ] **Step 8: Run GREEN + full suite** — `node --test tests/smoke.test.js tests/data.test.js`, then `node --test tests/` (expect 45 + new/extended, all pass; the chips test needs the ~45 s tour wait).

- [ ] **Step 9: Commit**

```bash
git add js/data.js js/ui.js css/style.css tests/data.test.js tests/smoke.test.js
git commit -m "feat: richer spec cards (8 rows) + keyStats chips on title cards + phone sheet scroll"
```

---

### Task 2: Sun selectable

**Files:**
- Modify: `js/planets.js` (constants ~line 28, hit loop ~line 330, `createBodies` JSDoc ~line 279)
- Modify: `tests/data.test.js` (new guard test)
- Modify: `tests/smoke.test.js` (new sun-tap test)

**Interfaces:**
- Consumes: `bodies.hitTargets` (raycast list consumed by `main.js pickBody`, unchanged), `director.flyTo('sun')` (already resolves — world origin), `ui.showInfoCard('sun')` (COPY.planets.sun exists).
- Produces: `SUN_HIT_RADIUS = 10` const in `planets.js`; `hitTargets` gains one mesh with `userData.bodyName === 'sun'`.

- [ ] **Step 1: Write the failing guard test** — in `tests/data.test.js`: `test('sun pick-sphere stays inside the inner system (guard)')` — read `js/planets.js` as text, `assert.match(src, /SUN_HIT_RADIUS = 10\b/)`, and assert numerically `BODIES.sun.radius <= 10 && 10 < BODIES.mercury.orbit.distance` (import `BODIES` already present). Comment in the test: the screen-space negative tap is deliberately not tested (perspective ambiguity); this guard pins the ruling.

- [ ] **Step 2: Run RED** — `node --test tests/data.test.js`. Expected: FAIL (no `SUN_HIT_RADIUS` literal yet).

- [ ] **Step 3: Write the failing sun-tap smoke** — in `tests/smoke.test.js`: `test('tap on the Sun flies to it')` — `page.goto(origin/index.html)` (default URL: tour plays; the establishing shot holds the camera at `[0, 55, 120]` targeting the origin from ~4 s to ~12 s after boot, and the shot transition to the Sun keeps the origin centered). Wait ready, `await new Promise(r => setTimeout(r, 6000))` (solidly inside the establishing dwell), then `page.mouse.click(640, 360)` (travel 0 px, < 400 ms → tap). Geometry fact making this deterministic: the ray from the establishing camera through screen center passes ≥ 4 units from every planet hit-sphere (all planets hug the ecliptic, |y| ≤ ~2, while the ray is high until it reaches the origin) and can only intersect the Sun's sphere. Then `waitForFunction('window.solarSystem.getState().focus === "sun"', {timeout: 8000})` and `#info-card` contains `Sun`; assert zero console errors.

- [ ] **Step 4: Run RED** — `node --test tests/smoke.test.js`. Expected: sun-tap FAILS (tap hits nothing → focus stays null); guard test still fails.

- [ ] **Step 5: Implement the Sun hit sphere** — in `js/planets.js`: add `const SUN_HIT_RADIUS = 10; // ruling 2026-12-19: visible disc 8 + touch margin, capped below Mercury's orbit (16)` next to `HIT_RADIUS_FACTOR`. After the `for (const [name, def] of Object.entries(BODIES))` loop closes, add:

```js
// The Sun's pick sphere (owner request 2026-12-19: the Sun is selectable).
// sun.js still owns the Sun's VISUALS; this is input geometry only — the
// same invisible-mesh pattern as the planets (r187 raycasts invisible
// objects; zero render cost). Radius ruled at 10: disc 8 + margin, and
// strictly inside Mercury's orbit (16) so inner-space taps keep releasing.
const sunHit = new THREE.Mesh(hitGeometry, hitMaterial);
sunHit.scale.setScalar(SUN_HIT_RADIUS);
sunHit.visible = false;
sunHit.userData.bodyName = 'sun';
group.add(sunHit); // group sits at the world origin
hitTargets.push(sunHit);
```

  Update the loop's skip comment (line ~331: `// the Sun: sun.js owns its visuals`) to note the hit sphere is added below the loop, and extend the `createBodies` JSDoc: `hitTargets` now holds 10 meshes (Sun + 9 orbiting bodies).

- [ ] **Step 6: Run GREEN** — `node --test tests/data.test.js tests/smoke.test.js`. Expected: PASS (guard + sun tap).

- [ ] **Step 7: Full suite + commit**

```bash
node --test tests/
git add js/planets.js tests/data.test.js tests/smoke.test.js
git commit -m "feat: Sun is selectable — capped pick sphere (radius 10) + guard and tap smokes"
```

---

### Task 3: Body selector (right-edge rail / phone panel)

**Files:**
- Modify: `js/data.js` (`SELECTOR_ORDER` export, `COPY.ui.selectorLabel`/`selectorAria`)
- Modify: `js/ui.js` (selector DOM in `initUI`, four API additions)
- Modify: `css/style.css` (rail/panel/toggle styles, info-card gutter, header comments)
- Modify: `js/main.js` (handler wiring, Esc consumption, pointerdown close, active-row sync, teardown null)
- Modify: `tests/data.test.js` (key list + order test)
- Modify: `tests/smoke.test.js` (desktop + phone smokes)

**Interfaces:**
- Consumes: `BODIES[name].displayName/accentHex`, `PLANET_ORDER` (data.js); `director.flyTo(name)`, `ui.showInfoCard(name)` (existing); `accentCss(hex)` helper (ui.js:57).
- Produces: `SELECTOR_ORDER = ['sun', ...PLANET_ORDER, 'moon']` (data.js). `COPY.ui.selectorLabel = 'Explore'`, `COPY.ui.selectorAria = 'Visit a world'`. ui.js API: `setBodySelectHandler(fn | null)` where `fn(name: string): void`; `setActiveBody(name | null)`; `closeSelectorPanel(): boolean` (true when it actually closed an open phone panel; false on desktop via `matchMedia('(max-width: 700px)')` guard). DOM: `#selector` (nav, contains `ul.selector-list` of `li > button.selector-row[data-body]` each with `span.selector-dot` + `span.selector-name`), `#selector-toggle` (button, `aria-expanded`, `aria-controls="selector"`).

- [ ] **Step 1: Write the failing data tests** — `tests/data.test.js`: extend the `copy ui strings exist` key list with `'selectorLabel'` and `'selectorAria'`; new test `selector order covers every body once`: `SELECTOR_ORDER` (new import) equals `['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'moon']` — exact order (Sun first, planets in `PLANET_ORDER`, Moon last), length 10, every entry `Object.hasOwn(BODIES, …)`.

- [ ] **Step 2: Run RED** — `node --test tests/data.test.js`. Expected: FAIL (`SELECTOR_ORDER` not exported; COPY keys missing).

- [ ] **Step 3: Add the data exports** — `js/data.js`: after `PLANET_ORDER` add `export const SELECTOR_ORDER = ['sun', ...PLANET_ORDER, 'moon'];` with a one-line comment (Sun first, then planets, then the Moon — the selector's fixed order). In `COPY.ui` add `selectorLabel: 'Explore'` and `selectorAria: 'Visit a world'`.

- [ ] **Step 4: Run data tests GREEN** — `node --test tests/data.test.js`. Expected: PASS.

- [ ] **Step 5: Write the failing smokes** — `tests/smoke.test.js`, two tests:

  (a) `selector rail lists every body and row-click takes over` (desktop, default viewport): goto + ready; `#selector` computed `display !== 'none'`; `#selector .selector-row` count === 10; first `.selector-name` text `Sun`, last `Moon`; `#selector-toggle` computed `display === 'none'`; pointer-events discipline: `getComputedStyle(document.querySelector('#ui')).pointerEvents === 'none'` AND `getComputedStyle(document.querySelector('#selector')).pointerEvents === 'auto'`. Then — during the still-running tour — `page.click('#selector [data-body="earth"]')`; `waitForFunction('window.solarSystem.getState().focus === "earth"', {timeout: 8000})`; `#info-card` contains `Earth`; then `waitForFunction("document.querySelector('[data-body=\"earth\"]').classList.contains('active')", {timeout: 5000})` (the active class lands via the frame loop's change-gated sync — a race if read immediately); zero console errors.

  (b) `phone: toggle opens the panel, rows select, Esc consumes first` (mobile): `page.setViewport({width: 375, height: 667})` BEFORE goto; goto + ready; `#selector` computed `display === 'none'`; `#selector-toggle` visible (`display !== 'none'`) and its box ≥ 44×44 px (DESIGN.md tap-target pin); click toggle → `#selector` has class `panel-open`, toggle `aria-expanded === 'true'`; press `Escape` → `panel-open` gone AND `getState().mode` still `intro` or `tour` (camera untouched — the pin); click toggle again, click `[data-body="mars"]` → panel closed, `focus === 'mars'`, `#info-card` contains `Mars`; zero console errors.

- [ ] **Step 6: Run RED** — `node --test tests/smoke.test.js`. Expected: both FAIL (no selector DOM yet).

- [ ] **Step 7: Build the selector DOM + API in `js/ui.js`** — import `{ buildCardData, BODIES, SELECTOR_ORDER }` from `./data.js`. Inside `initUI`, after the fallback card and BEFORE `root.append(...)`: build `#selector-toggle` (button, text `ui.selectorLabel`, `aria-expanded="false"`, `aria-controls="selector"`, `type="button"`) and `nav#selector` (`aria-label` = `ui.selectorAria`) containing one `ul.selector-list`; per `SELECTOR_ORDER` entry an `li > button.selector-row` (`type="button"`, `data-body` = name) with `span.selector-dot` (inline `style.background = accentCss(BODIES[name].accentHex)`) + `span.selector-name` (`BODIES[name].displayName`). `root.append` order: `loader, titleCard, infoCard, hint, credits, selector, selectorToggle, resume, fallback` — selector paints above cards/hint/credits, under the resume/fallback overlays and the loader. State + API additions to the returned object:

  - `setBodySelectHandler(fn)`: stores `selectHandler` (default null); row click listener (attached once per row at build time) calls `selectHandler?.(name)`, then `closeSelectorPanel()`.
  - `setActiveBody(name)`: toggles `.active` + `aria-current="true"` (removed otherwise) on the row whose `data-body === name`; no-op writes when unchanged (track `activeRow`).
  - `closeSelectorPanel()`: if `!matchMedia('(max-width: 700px)').matches` return false; if `#selector` lacks `panel-open` return false; remove the class, set toggle `aria-expanded="false"`, return true.
  - Toggle click: toggles `panel-open` + `aria-expanded` (opening never happens on desktop — the toggle is `display:none` there, unreachable).

  Update the ui.js header comment: the pointer-events ruling now reads "#ui children stay pointer-transparent EXCEPT the selector's own controls (rail/panel/toggle set `pointer-events: auto` in CSS); the canvas receives every pointer event outside those controls."

- [ ] **Step 8: Style the selector in `css/style.css`** — new section before "Phone ergonomics":

  - `#selector`: `position: absolute; pointer-events: auto;` (the sanctioned exception — comment it); desktop: `right: clamp(10px, 1.6vw, 20px); top: 50%; translate: 0 -50%; max-height: calc(100dvh - 120px); overflow-y: auto;` panel chrome matching `.card` (`background: var(--panel); border: 1px solid var(--panel-edge); border-radius: 12px;`).
  - `.selector-list`: `list-style: none; margin: 0; padding: 6px; display: grid; gap: 2px;`
  - `.selector-row`: `display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 8px 12px; background: none; border: 0; color: var(--ink-dim); font: inherit; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer;` `:hover` → `color: var(--ink); background: rgba(245,239,230,0.06);` `.active` → `color: var(--ink); background: rgba(245,239,230,0.10);`
  - `.selector-dot`: `width: 8px; height: 8px; border-radius: 50%; flex: none;`
  - `#selector-toggle`: `display: none;` on desktop; `pointer-events: auto;` when shown.
  - Info-card gutter (desktop only, new `@media (min-width: 701px)`): `.info-card { right: calc(clamp(16px, 3vw, 48px) + 172px); }` — the rail owns the right edge; the side panel clears it.
  - In the existing `@media (max-width: 700px)` block: `#selector { display: none; }`; `#selector.panel-open { display: block; position: absolute; top: calc(60px + env(safe-area-inset-top, 0px)); right: 12px; max-height: 60dvh; overflow-y: auto; }` (same panel chrome); `.selector-row { min-height: 44px; }` (≥44 px tap-target pin); `#selector-toggle { display: block; position: absolute; top: calc(12px + env(safe-area-inset-top, 0px)); right: 12px; min-width: 44px; min-height: 44px; padding: 0 14px; pointer-events: auto; background: var(--panel); border: 1px solid var(--panel-edge); border-radius: 999px; color: var(--ink-dim); font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; cursor: pointer; }`
  - Update the css header comment (lines ~16–19) with the same selector-exception wording as ui.js.

- [ ] **Step 9: Wire `js/main.js`** — five edits: (1) after `createDirector(...)` (line ~277) add `ui.setBodySelectHandler((name) => { director.flyTo(name); ui.showInfoCard(name); });` (flyTo first — it sets focus + leaves tour mode; showInfoCard is idempotent with the frame-loop sync). (2) In `teardown()` add `ui.setBodySelectHandler(null);` (no stale-director clicks during the re-boot gap). (3) In `onKeyDown`'s Escape branch, FIRST line: `if (ui.closeSelectorPanel()) return;` — an open phone panel consumes Esc; camera untouched (pinned smoke). (4) In `onPointerDown` add `ui.closeSelectorPanel();` — any canvas interaction closes the panel. (5) Active-row sync: declare `let lastSelectorFocus = null;` beside `infoCardFocus` (line ~361); after `state.focus = director.state.focus;` (line ~430) add the change-gated `if (state.focus !== lastSelectorFocus) { lastSelectorFocus = state.focus; ui.setActiveBody(state.focus); }`.

- [ ] **Step 10: Run GREEN** — `node --test tests/data.test.js tests/smoke.test.js`. Expected: PASS (both smokes + data tests).

- [ ] **Step 11: Full suite + commit**

```bash
node --test tests/
git add js/data.js js/ui.js css/style.css js/main.js tests/data.test.js tests/smoke.test.js
git commit -m "feat: body selector — desktop right-edge rail, phone toggle panel, active-row sync"
```

---

### Task 4: bun toolchain (dual-compat)

**Files:**
- Modify: `package.json` (scripts → bun, `trustedDependencies`)
- Delete: `package-lock.json` (bun.lock supersedes it; bun is the primary toolchain)
- Create: `bun.lock` (generated)

**Interfaces:**
- Consumes: existing scripts' entry points (`tests/`, `tools/serve.mjs`, `tools/build-assets.mjs`) — unchanged code; bun 1.5.0 runs `node:test`-importing files natively (spike-verified).
- Produces: `bun run test` / `bun run serve` / `bun run build:assets` as the documented commands; `node --test tests/` keeps working (dual-runner guarantee).

- [ ] **Step 1: Convert the scripts** — `package.json`: `"test": "bun test tests/"`, `"serve": "bun tools/serve.mjs 8181"`, `"build:assets": "bun tools/build-assets.mjs"`. Add `"trustedDependencies": ["puppeteer"]` (bun gates dependency postinstall scripts; puppeteer's downloads/links the Chromium the smoke suites launch). KEEP the existing `allowScripts` field (npm-side documentation per README).

- [ ] **Step 2: Install under bun** — `bun install` (generates `bun.lock`; re-resolves node_modules). Then `git rm package-lock.json`. If bun's install output shows unmet-trust warnings for anything besides puppeteer, investigate before proceeding (sharp ships prebuilt `@img/*` binaries and needs no script).

- [ ] **Step 3: Full suite under bun** — `bun test tests/`. Expected: ALL green including the puppeteer suites (Chromium launches under bun — the spike only proved the import). **Escape hatch (spec ruling):** if puppeteer misbehaves under bun (launch/CDP failures), STOP and report to the owner for a ruling — do not silently revert the scripts or special-case tests.

- [ ] **Step 4: Dual-runner proof** — `node --test tests/` still fully green (test files were untouched; this pins the dual-compat guarantee). Also `bun run serve` responds: start it, `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8181/index.html` → `200`, kill it.

- [ ] **Step 5: Commit**

```bash
git add package.json bun.lock   # the package-lock.json deletion was staged by `git rm` in step 2
git commit -m "chore: toolchain to bun — scripts, trustedDependencies, bun.lock; node --test stays green"
```

---

### Task 5: README + AGENTS.md + version bump

**Files:**
- Modify: `README.md` (rewrite)
- Create: `AGENTS.md`
- Modify: `js/main.js:28` (`APP_VERSION = '1.1.0'` — verified: the only test assertion is `typeof version === 'string'`, integration.test.js:100)

**Interfaces:**
- Consumes: everything Tasks 1–4 produced (final command set, features, deploy story).
- Produces: the repo's human-facing doc (README) and agent-facing doc (AGENTS.md); version string `1.1.0`.

- [ ] **Step 1: Rewrite `README.md`** — required beats (structure is the builder's; copy strings below are exact): positioning line verbatim `AI Basalt x Qwen4-35B-A3B-NVFP4 test project` near the top; what the exhibit is (keep the current opening paragraph's substance, updated: selector, selectable Sun, 8-row spec cards); live-demo URL `https://thomaschampagne.github.io/ai-sandbox-solar-system/`; quick start `bun install` + `bun run serve` → `http://localhost:8181` (keep the `python3 -m http.server` no-toolchain fallback and the `file://` warning); the attribution blockquote VERBATIM as today; asset regeneration section (`bun run build:assets`, allowScripts + trustedDependencies notes); a "Deploy to GitHub Pages" section (push to `main` → Actions workflow → URL; caveat: if the site 404s after a green run, Settings → Pages → Source = "GitHub Actions"); testing section (`bun test` and `node --test tests/` both supported); kiosk/quality-override flags (`?quality=`, `?tex=`, `?idle=`, `?debug=1`, `?fallback=1`); pointer to `DESIGN.md` for tuning. Remove every stale 8080/npm-primary reference.

- [ ] **Step 2: Write `AGENTS.md`** — beats: project identity (one line, same positioning); commands (`bun test tests/`, `node --test tests/`, `bun run serve`, `bun run build:assets`); architecture map (one line per `js/` module + `tools/` + `tests/`); invariants an agent must not break: DESIGN.md binding; COPY-only strings; pointer-events discipline (+ selector exception); allocation-free frame loop + change-gated DOM sync; bloom constants pinned (T8); corona envelope + `tests/corona.test.js` guards; Sun pick-sphere cap guard; fixed body set (Pluto out, owner ruling); relative-URLs-only (Pages subpath); dual-runner tests (never import `bun:test`); puppeteer launch flags `--no-sandbox --enable-unsafe-swiftshader` + the SwiftShader tier-step-down caveat; conventional commits.

- [ ] **Step 3: Bump the version** — `js/main.js:28` → `const APP_VERSION = '1.1.0';`.

- [ ] **Step 4: Verify + commit** — `node --test tests/integration.test.js` (version assertion) green; `grep -rn "8080" README.md AGENTS.md` → no matches.

```bash
git add README.md AGENTS.md js/main.js
git commit -m "docs: README rewrite (positioning, bun, Pages), AGENTS.md, v1.1.0"
```

---

### Task 6: GitHub Pages deploy

**Files:**
- Create: `.github/workflows/pages.yml`

**Interfaces:**
- Consumes: committed history on `main` (remote `origin` = `git@github.com:thomaschampagne/ai-sandbox-solar-system.git`, already in sync at wave start; gh CLI authenticated as thomaschampagne).
- Produces: live site at `https://thomaschampagne.github.io/ai-sandbox-solar-system/`, deployed by Actions on every push to `main`.

- [ ] **Step 1: Write the workflow** — `.github/workflows/pages.yml`:

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: .
      - id: deployment
        uses: actions/deploy-pages@v4
```

  Notes for the implementer: uploading `.` is safe — `node_modules/` and `tools/cache/` are gitignored (never in the checkout) and GitHub Pages does not serve dotfiles/dot-directories, so no `.nojekyll` is needed with an Actions deploy.

- [ ] **Step 2: Commit + push the whole wave** — `git add .github/workflows/pages.yml && git commit -m "ci: deploy to GitHub Pages on push to main"` then `git push origin main` (pushes Tasks 1–5 + this commit; remote `main` is an ancestor of local — verified at plan time — so this is a fast-forward, no reconciliation).

- [ ] **Step 3: Watch the run** — `gh run list --repo thomaschampagne/ai-sandbox-solar-system --branch main --limit 3`, then `gh run watch <id> --repo thomaschampagne/ai-sandbox-solar-system --exit-status`. Expected: green.

- [ ] **Step 4: Verify the live site** —
  `curl -sI https://thomaschampagne.github.io/ai-sandbox-solar-system/` → `200`;
  `curl -sI https://thomaschampagne.github.io/ai-sandbox-solar-system/vendor/three/build/three.module.js` → `200`;
  `curl -s https://thomaschampagne.github.io/ai-sandbox-solar-system/ | grep -c importmap` → `1`.
  If the site 404s after a green run: `gh api repos/thomaschampagne/ai-sandbox-solar-system/pages` to inspect; the documented fallback is Settings → Pages → Source = "GitHub Actions" (owner action), then re-curl. Do not mark the task done on a 404.

- [ ] **Step 5: Final report to owner** — live URL, suite status under both runners, and the one caveat (first-deploy Pages source) if it applied.

---

## Self-review notes (controller, post-write)

- Spec coverage: selector (Task 3), specs (Task 1), Sun selection (Task 2), bun (Task 4), README/AGENTS (Task 5), Pages (Task 6), Pluto audit (settled in spec, no task needed), port 8181 (Task 4 scripts + Task 5 docs).
- Type consistency: `SELECTOR_ORDER`, `setBodySelectHandler/setActiveBody/closeSelectorPanel` signatures match between Tasks 1/3 data+ui and the main.js wiring; `keyStats` schema matches between data.test assertions, COPY table, and renderCard.
- Proportion: the plan is longer than the spec because the COPY table and workflow YAML are pinned copy/config the executor must not invent; prose steps stay signature-level.