# Solar System

AI Basalt x Qwen4-35B-A3B-NVFP4 test project

![Basalt console serving qwen4-35b-a3b — 451 tok/s decode, 6,377 tok/s prefill, 94.7% expert VRAM on an RTX 5070 Ti](docs/images/basalt-console.png)

**What this is:** a performance-test project — nothing else. The single objective is
to test the Qwen4-35B-A3B model in NVFP4 on an RTX 5070 Ti, served through Basalt:
model performance in this environment is the whole point (the screenshot above is
that environment, live). The solar-system exhibit is the test workload — there are
no other expectations.

A photoreal, cinematic 3D solar system for the public web — the Sun, eight
planets, and the Moon, ten selectable worlds in all, rendered with real
surface maps, custom shaders (day/night terminators, atmosphere rims, bloom,
ACES tone mapping), and a Milky Way backdrop. It opens with an automatic
attract tour with title cards; any touch or click takes over, and tapping a
world — or picking it from the body selector, a right-edge rail on desktop
and a toggle panel on phones — flies the camera to it with an 8-row spec
card; the tour resumes after idle. One build serves everyone: phones get a
lighter texture set and touch-first UI, museum screens get kiosk mode and
unattended-run hardening (WebGL context-loss recovery, adaptive quality
tiers, silent-reload safety net). Everything is same-origin — three.js is
vendored and the textures are bundled — so the folder works offline from any
static server, with no backend and no runtime dependencies.

> Planetary and sky textures: Solar System Scope — solarsystemscope.com (CC BY 4.0). Earth normal/specular maps: three.js examples. Built with three.js (MIT).

**Live demo:** `https://thomaschampagne.github.io/ai-sandbox-solar-system/`
— deployed by GitHub Actions on every push to `main` (see below).

## Quick start

```sh
bun install      # dev tooling only (puppeteer + sharp — tests and asset builds)
bun run serve    # → http://localhost:8181
# …or, with no toolchain at all:
python3 -m http.server 8181
```

**`file://` will not work.** ES modules, the import map, and texture fetches
are all subject to origin/CORS rules that browsers refuse to apply to
`file://` pages — the exhibit would never load. Any static server works;
nothing else is required.

## Regenerating assets

The shipped textures are built, not hand-picked. To rebuild both sets:

```sh
bun install            # needs network once (downloads puppeteer + sharp)
bun run build:assets   # downloads sources, downscales with sharp, writes assets/
```

The build downloads from the Solar System Scope catalog and the three.js
examples, caches originals in `tools/cache/` (gitignored; cached files are
reused), downscales to the resolution policy, re-verifies every output's
dimensions, and prints per-set totals. It needs network access once; after
that, `assets/` is committed and reproducible.

Actual asset footprint: **~17 MB total — 13 MB full set + 3.6 MB mobile set.**
A phone loads only the mobile set (~3.6 MB of textures on top of the code).

Two environment notes for fresh machines:

- **Install-script trust — `trustedDependencies` / `allowScripts` in
  `package.json`:** of the two tooling dependencies, only `puppeteer` runs
  an install script (its postinstall downloads/links the bundled Chromium);
  `sharp` ships prebuilt binaries through optional platform-specific deps
  (`@img/*`) and needs no script gating. Bun refuses to run untrusted
  dependency scripts, so `trustedDependencies` whitelists puppeteer's
  postinstall and `bun install` works out of the box; `allowScripts` is kept
  alongside as documentation for package managers that gate dependency
  install scripts that way. Keep them (or allow the script through your
  package manager's equivalent mechanism), or the test suite will fail on a
  missing Chromium binary.
- **Fresh Linux containers:** launching Chromium (via puppeteer, for the
  test suites) additionally needs Chrome's system libraries. On
  Fedora/RHEL/CentOS: `dnf install nss atk at-spi2-atk cups-libs libdrm
  mesa-libgbm alsa-lib pango` (Debian/Ubuntu equivalents: `libnss3
  libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgbm1 libasound2
  libpango-1.0-0`). The exhibit itself needs none of this — only the test
  run does.

## Deploy to GitHub Pages

The documented deploy target is GitHub Pages, served straight from this repo:

1. Push to `main`.
2. The **Deploy to GitHub Pages** Actions workflow
   (`.github/workflows/pages.yml`) uploads the repo root and deploys it as
   a Pages site on every push to `main`.
3. The site is then at
   `https://thomaschampagne.github.io/ai-sandbox-solar-system/`.

**Caveat (first deploy):** if the site 404s after a green run, set
Settings → Pages → Source = **"GitHub Actions"**, then re-check.

Any other static host works too (Netlify, S3, nginx, Apache…) — there are no
server-side requirements. When self-hosting:

- **Long cache headers for `assets/` and `vendor/`** (they never change
  between releases): e.g. `Cache-Control: public, max-age=31536000,
  immutable`. HTML/CSS/JS can stay short-lived or use revalidation.
- Revisits hit the browser cache — after the first load the exhibit opens
  almost instantly.

## Museum kiosk

- Launch Chromium in kiosk mode pointed at the local (or hosted) URL:

  ```sh
  chromium-browser --kiosk --app=http://localhost:8181
  ```

- **Auto-restart:** for unattended runs, supervise the browser so a crash or
  an accidental quit relaunches it (a systemd unit with `Restart=always`, or
  a small watchdog loop in the kiosk session script).
- **GPU-acceleration check:** open `chrome://gpu` once on the kiosk machine
  and confirm WebGL2 is hardware-accelerated. Software rendering (SwiftShader)
  works — the quality watchdog steps tiers down automatically — but a real GPU
  is what the 60 fps target is built for.
- **Offline option:** copy the whole folder to the kiosk machine and serve it
  locally (`bun run serve` or `python3 -m http.server 8181`). Nothing else is
  needed — three.js is vendored and every texture is bundled; the exhibit
  makes zero requests to other origins.

## Debug flags

All flags are optional query-string parameters:

| Flag | Effect |
|---|---|
| `?debug=1` | Shows the debug overlay (top-left): FPS, quality tier, texture set, body count, director mode. |
| `?tex=full\|mobile` | Forces the texture set (skips device detection). |
| `?quality=high\|med\|low` | Forces the quality tier (`med` normalizes to `medium`). The watchdog may still adjust it at runtime. |
| `?idle=<s>` | Idle seconds before the attract tour resumes after takeover (default 45). |
| `?texfail=<name>` | Test hook: rejects that texture load immediately, exercising the procedural-fallback path (e.g. `?texfail=earth_daymap`). |
| `?fallback=1` | Skips 3D init entirely and shows the old-browser fallback card (test hook for the guard path). |

## Tuning knobs

- **Distances, speeds, copy → `js/data.js`:** the `SCALE` table (orbit
  distances, radii, time scale, fly-to duration, idle timeout), the `BODIES`
  table (per-planet orbital/rotation/tilt data and texture manifests),
  `SELECTOR_ORDER` (the body-selector row order), and the `COPY` block —
  every human-visible string lives there (including the 8-row spec tables
  and the key-stat chips on title cards), so a museum can reword or translate
  the exhibit without touching logic.
- **Tour shots → `SHOTS` in `js/director.js`:** the 12-shot attract loop
  (camera offsets, dwell/travel times, drift, which shots carry title cards).
- **Quality tiers → `js/quality.js`:** watchdog thresholds (downgrade
  streak, upgrade seconds), the weak-device heuristics, and the tier ladder.
- **Counts → `js/starfield.js` / `js/belt.js`:** star and asteroid counts per
  tier.
- **DESIGN.md** is the binding design document (intent, budgets, resolution
  policy, interaction model) — read it before tuning anything it pins.
- **Framing note (moon fly-to):** the director parks a fly-to camera at
  body radius × 6 — for the Moon that is ≈ 1.62 scene units, slightly inside
  `OrbitControls.minDistance = 2` (`js/scene.js`). The result is a benign,
  static framing offset (verified), not a bug. Do **not** lower
  `minDistance` globally to "fix" it without checking planet-radius clipping
  on the other bodies.

## Tests

```sh
bun run test         # wraps: bun test --timeout 300000 tests/
node --test tests/  # the equally-supported second runner
```

Maintainer note: bun's default per-test timeout is 5 s and the Chrome smoke
suites legitimately exceed it — raw `bun test tests/` without the flag fails
17/52. The wrapper encapsulates the required `--timeout 300000`; don't drop
it.

Covers the data module (config, copy, spec tables, selector order, Sun
pick-sphere guard), asset-pipeline outputs, pure simulation math, corona
falloff invariants, the quality heuristics/watchdog, the camera director,
headless-Chromium smoke suites (rendering, overlays, body selector, Sun tap,
fallback path), and the final integration suite (context-loss recovery,
tap-to-fly input, and a 60-second soak asserting stable fps, bounded heap
growth, and zero console errors). The browser suites launch Chromium with
SwiftShader software rendering, so the whole suite takes a couple of
minutes; the two browser files run in parallel on ephemeral ports.
