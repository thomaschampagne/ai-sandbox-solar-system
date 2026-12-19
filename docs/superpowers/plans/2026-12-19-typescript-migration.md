# TypeScript Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate the entire solar-system exhibit to strict TypeScript with bun 1.5.0 as the only toolchain (fmt/lint/typecheck/test/build/serve), shipping a bundled `dist/` that GitHub Pages serves — zero behavior change, all 53 tests preserved, node retired as an executor.

**Architecture:** Pipeline-before-code. Toolchain config and the build/serve pipeline land while sources are still `.js` (suite green at every gate); then modules rename+type in three domain batches; then tests; then repo-wide fmt/lint/zero-any gates; then docs+version; finally the quality-gated deploy. Import specifiers keep `.js` extensions throughout — files become `.ts` and both bun and tsc map `.js`→`.ts` (probe-verified, see below).

**Tech Stack:** bun 1.5.0 (test runner, fmt, lint, build, serve), TypeScript 6.0.3 strict (`tsc --noEmit` type-check gate only — bun strips types, never checks), three@0.187.0 + @types/three@0.187.0 (bundled at build time), puppeteer 26.3.0 (browser tests), GitHub Actions Pages (artifact = `dist/`).

**Spec:** `docs/superpowers/specs/2026-12-19-typescript-migration-design.md` (owner-approved 2026-12-19, commit `9795457`)

## Global Constraints

- **All-bun toolchain:** every command runs through bun 1.5.0 (`bun run <script>`, `bun test`, `bun build`, `bun fmt`, `bun lint`). node is never an executor (no `node --test`, no `npm`). `node:` standard-library API imports in code/tests ARE allowed (owner: "they set some standards") — tests keep `node:test` + `node:assert/strict`.
- **Test wrapper:** `bun test --timeout 300000 tests/` (bun's 5 s per-test default fails the Chrome suites; raw `bun test tests/` remains a documented footgun). From Task 3 the wrapper is prefixed with a build (exact command pinned in Task 3).
- **Zero `any`:** tsconfig `strict: true`; `typescript/no-explicit-any` = error (bunfig `[lint.rules]`). Genuinely unavoidable friction → STOP and report for owner ruling. Never an unjustified `@ts-expect-error`.
- **Zero behavior change:** COPY-only strings (`js/data.ts` `COPY`); pointer-events discipline (sole exceptions `#selector`, `#selector-toggle`); allocation-free frame loop; bloom constants pinned (threshold 0.85); corona envelope + `tests/corona.test.js` mirror synced with any GLSL-touching change (GLSL does not change in this wave — only guard file paths); `SUN_HIT_RADIUS = 10` (< Mercury 16) guard; fixed ten-body set; puppeteer flags `--no-sandbox --enable-unsafe-swiftshader`; serve port 8181.
- **Verbatim pins:** README positioning line (`AI Basalt x Qwen4-35B-A3B-NVFP4 test project`) and the attribution blockquote stay byte-identical (grep-verified in Task 9).
- **Relative URLs only:** `dist/index.html` references bundle/css/assets relatively — the site must work under the Pages subpath `/ai-sandbox-solar-system/`.
- **Process:** conventional commits (`feat:`/`fix:`/`docs:`/`chore:`/`ci:`); clean tree + `bun run test` green at every task gate; subagents pinned to model `llamacpp/qwen4-35b-a3b`; no mid-wave check-ins (stop only for BLOCKED/NEEDS_CONTEXT/owner-ruling).
- **Exact dependency pins:** `three@0.187.0`, `@types/three@0.187.0` (exact — zero drift from vendored r187); `typescript`, `@types/node`, `@types/bun` latest-at-install, pinned by `bun.lock`.

## Facts pinned by probe (2026-12-19, controller-run; implementers do not re-derive)

| # | Fact | Evidence |
|---|------|----------|
| P1 | `.js` import specifiers resolve to `.ts` files under `bun run`, `bun build`, from both `.ts` and `.js` importers | probe dir: `b.ts`/`c.js` importing `'./a.js'` → ran + bundled fine |
| P2 | `node:test` + `node:assert/strict` inside `.ts` passes under `bun test` | probe: 1 pass / 0 fail |
| P3 | `bun build <html> --target browser --outdir <dir>` bundles HTML entries natively: script refs rewritten to hashed bundle, CSS `<link>` becomes hashed `.css` asset, sourcemaps emitted | probe: out2/out3 outputs |
| P4 | tsc 6.0.3 (`moduleResolution: bundler`, strict) accepts `.js` specifiers mapping to `.ts` files | probe: tsc exit 0 |
| P5 | `typescript/no-explicit-any` is a built-in bun lint rule (no plugin needed); `[lint.rules]` bunfig table supported (`bun lint --init` scaffold) | `bun lint --rules` + init scaffold |
| P6 | importmap script tags PASS THROUGH the HTML bundler untouched (safe during Tasks 1–2; removed in Task 3) | probe P6a: importmap survived verbatim in output html |
| P7 | `bun fmt` defaults to DOUBLE quotes; config via bunfig `[fmt]` (camelCase keys: `printWidth`, `semi`, …) and honors `.editorconfig`; `--single-quote` flag exists | probe P6b: `'single'` → `"single"` |
| P8 | `bun lint --init` scaffold shape: `[lint] typeAware` + `[lint.rules]` map | init probe |

## Review Focus

1. **three.js resolution after importmap/vendor removal** — bare `'three'` + addon imports must resolve from node_modules at build time; the dist bundle must contain three r187. Expected: page loads, no console errors. Pinned by: Task 3 (smokes green serving dist) + Task 10 (live bundle greps).
2. **Subpath-relative URLs in the deployed dist** — bundle/css/asset references relative (`./…`), never absolute `/…`. Expected: site works under `/ai-sandbox-solar-system/`. Pinned by: Task 10 deployed-html greps + asset fetch 200.
3. **Stale/missing dist during test runs** — tests must exercise a freshly built artifact. Expected: green suite ⇒ shipped code. Pinned by: Task 3 wrapper (`bun tools/build.ts && …`) + its verification step.
4. **bun fmt vs static guards / verbatim pins** — the fmt pass must not break source-grep guards or touch markdown. Expected: guards green post-fmt; attribution/positioning byte-identical. Pinned by: Task 8 (fmt scope = code only; suite green after; guard fixes in same commit) + Task 9 (verbatim greps).
5. **`any`-creep during mechanical renames** — typing must not smuggle `any` to satisfy tsc. Expected: strict-clean codebase. Pinned by: Task 6 (whole-codebase `bun run typecheck` exit 0) + Task 8 (lint rule + zero-`any` guard test with red-green proof).

---

### Task 1: Toolchain scaffold

**Files:**
- Create: `tsconfig.json`, `bunfig.toml`
- Modify: `package.json` (scripts + devDependencies), `bun.lock`
- Test: none new — gates are the existing suite + script runs

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `bun run typecheck` / `bun run lint` / `bun run fmt` scripts; tsconfig (auto-discovered by tsc and `bun lint --tsconfig` nearest-file behavior); dependency set for all later tasks: `three@0.187.0`, `@types/three@0.187.0`, `typescript`, `@types/node`, `@types/bun` (or `bun-types` fallback — see step 2).

- [ ] **Step 1: Install dependencies**

Run: `bun add -d three@0.187.0 @types/three@0.187.0 typescript @types/node @types/bun`
Expected: exit 0; `bun.lock` updated; puppeteer/sharp/trustedDependencies/allowScripts untouched. If `@types/bun` does not resolve, use `bun-types` instead and note it for step 2's tsconfig `types` entry.

- [ ] **Step 2: Create `tsconfig.json`** (pinned — the `types` array entry for bun follows step 1's outcome: `"bun"` for @types/bun, `"bun-types"` for bun-types)

```json
{
  "compilerOptions": {
    "lib": ["DOM", "DOM.Iterable", "ESNext"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ESNext",
    "strict": true,
    "noEmit": true,
    "allowJs": true,
    "checkJs": false,
    "skipLibCheck": true,
    "types": ["node", "bun"]
  },
  "include": ["js", "tests", "tools"]
}
```

`allowJs: true` + `checkJs: false` = transition mode: current `.js` sources enter the program unchecked; after Task 6 the program is entirely `.ts`.

- [ ] **Step 3: Create `bunfig.toml`** (pinned; scaffold shape from P8)

```toml
[lint.rules]
"typescript/no-explicit-any" = "error"
```

- [ ] **Step 4: Add scripts to `package.json`** (pinned; existing `test`/`serve`/`build:assets` untouched in this task)

```json
"typecheck": "tsc --noEmit",
"lint": "bun lint",
"fmt": "bun fmt ."
```

- [ ] **Step 5: Verify the scaffold empirically**

- Types wiring probe (throwaway, outside the repo): a temp dir with a `probe.ts` using `Bun.serve({...})` + a `node:test` import, compiled with the repo tsconfig's compilerOptions via `bun x tsc --noEmit` → exit 0. If `types` entries conflict, adjust per step 2's note and re-probe. Report the outcome.
- `bun run typecheck` in the repo → exit 0 (program = allowJs'd `.js`, unchecked).
- `bun lint --rule 'typescript/no-explicit-any: error' /tmp/<probe>/any.ts` where any.ts contains `const y: any = 1;` → reports the violation (confirms P5 through bunfig/script config too).
- `bun run test` → **53 pass / 0 fail** (no source touched).

- [ ] **Step 6: Commit**

```bash
git add tsconfig.json bunfig.toml package.json bun.lock
git commit -m "chore: TS toolchain scaffold — tsconfig, deps, lint config, scripts"
```

Note for the report: if `bun run lint` (plain, no rule flag) surfaces pre-existing issues in current `.js` code, RECORD the baseline output — fixing them belongs to Task 8, not here. The T1 gate is "scripts run", not "lint green".

---

### Task 2: Build pipeline

**Files:**
- Create: `tools/build.ts`
- Modify: `.gitignore` (add `dist/`), `package.json` (scripts `build`, `dev`)
- Test: none new — verification is build output + suite green

**Interfaces:**
- Consumes: nothing from Task 1 beyond bun itself.
- Produces: `bun run build` → `dist/` containing `index.html` (rewritten refs), hashed `index-*.js` (+`.map`), hashed `index-*.css` (+`.map`), and a full `assets/` copy. `bun run dev` → watch-mode rebuild. Task 3 serves `dist/`; Task 10 deploys it.

- [ ] **Step 1: Write `tools/build.ts`** (pinned design; types required — it is a `.ts` file under strict tsconfig, zero `any`)

Behavior:
1. Remove `dist/` first: `fs.rm('dist', { recursive: true, force: true })` (`node:fs/promises` — allowed standards API).
2. Spawn the bun CLI (P3-proven flags), inheriting stdio, failing on non-zero exit:
   `bun build index.html --target browser --outdir dist --production --sourcemap=linked`
   via `Bun.spawn`, plus forward `process.argv.slice(2)` (so `--watch` reaches bun build for `dev`).
3. Copy `assets/` → `dist/assets/` recursively (`fs.cp(..., { recursive: true })`) — textures are runtime-fetched, not bundle inputs.
4. Print a summary listing of `dist/`.

- [ ] **Step 2: `.gitignore` += `dist/`** (append; keep existing entries)

- [ ] **Step 3: Add scripts** (pinned)

```json
"build": "bun tools/build.ts",
"dev": "bun tools/build.ts --watch"
```

- [ ] **Step 4: Verify the build**

- `bun run build` → exit 0.
- `ls dist/` → `index.html`, hashed js + map, hashed css + map, `assets/`.
- `grep -o 'src="[^"]*"' dist/index.html` → relative `./index-*.js` reference.
- `grep -o 'href="[^"]*\.css"' dist/index.html` → relative `./index-*.css`.
- `ls dist/assets | wc -l` equals `ls assets | wc -l`.
- Note: importmap still passes through in dist (P6) — expected until Task 3.

- [ ] **Step 5: Suite green** — `bun run test` → **53 pass / 0 fail** (still serving source root; dist unused so far).

- [ ] **Step 6: Commit**

```bash
git add tools/build.ts .gitignore package.json
git commit -m "feat: bun build pipeline — dist bundle via html entry, assets copy"
```

---

### Task 3: Serve switch — `dist` becomes the served+tested artifact; importmap and vendor/ die

**Files:**
- Create: `tools/serve.ts`
- Delete: `tools/serve.mjs` (`git rm`), `vendor/` (`git rm -r`)
- Modify: `index.html` (remove the importmap block, lines 10–17), `tests/smoke.test.js:1-12` + `tests/integration.test.js:1-19` (helpers), `package.json` (`test`, `serve` scripts)

**Interfaces:**
- Consumes: `dist/` from Task 2.
- Produces (Task 7's test rename and every smoke depend on these exact shapes):

```ts
// tools/serve.ts
export interface ServeHandle { port: number; origin: string; stop(): void }
export function createServer(opts?: { root?: string; port?: number; host?: string }): ServeHandle
```

Test helpers keep returning `{ server, origin }` where `server` is a thin `{ close(): void }` wrapper around `handle.stop()` — existing call sites (browser teardown etc.) unchanged.
CLI: `bun tools/serve.ts [port=8181]` serves `dist/`; if `dist/` is missing → exit 1 with message ``dist/ missing — run `bun run build` first``.

- [ ] **Step 1: Write `tools/serve.ts`** (pinned design; zero `any`)

- `Bun.serve({ port, hostname: host ?? '127.0.0.1', fetch })` static handler over `root` (default `dist/`): decode pathname; trailing `/` → `index.html`; traversal guard (`filePath.startsWith(root + sep)`); MIME map carried over from `serve.mjs` (`.html .js .css .json .jpg .png .svg .ico`) plus `.map` → `application/json; charset=utf-8`; `Bun.file()` responses; plain 404 otherwise.
- `createServer` returns `{ port, origin: \`http://${host ?? '127.0.0.1'}:${port}\`, stop: () => server.stop() }`.
- CLI branch (`import.meta.main`): parse optional port arg (default 8181), verify `dist/` exists, serve, log the URL.

- [ ] **Step 2: Probe ephemeral-port exposure** (P3-unverified Bun detail)

Temp script: `createServer({ port: 0 })` → is the assigned port reflected on the handle? Fetch `origin` → expect 200. If `Bun.serve({port: 0})` does not expose the actual port, fall back to sequential-port probing (8181..8199) inside `createServer` and record the outcome in the report. Delete the temp script after.

- [ ] **Step 3: Replace the serve tool** — `git rm tools/serve.mjs` (after serve.ts is written and probed).

- [ ] **Step 4: Update test helpers** (`tests/smoke.test.js`, `tests/integration.test.js` — still `.js` in this task):

```js
import { createServer } from '../tools/serve.js';   // .js specifier → serve.ts (P1)
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
export async function startServer() {
  const h = createServer({ root: DIST, port: 0 });
  return { server: { close: h.stop }, origin: h.origin };
}
```

(Adapt to each file's existing teardown usage — keep the returned `{ server, origin }` shape.)

- [ ] **Step 5: Update scripts** (pinned)

```json
"test": "bun tools/build.ts && bun test --timeout 300000 tests/",
"serve": "bun tools/build.ts && bun tools/serve.ts 8181"
```

The wrapper builds first: tests always exercise a freshly built shipped artifact (Review Focus 3).

- [ ] **Step 6: Remove the importmap + vendor** — delete the `<script type="importmap">…</script>` block (index.html lines 10–17; keep the `<script type="module" src="./js/main.js"></script>` tag — the bundler rewrites it in dist); `git rm -r vendor`.

- [ ] **Step 7: Verify**

- `bun run test` → **53 pass / 0 fail** serving `dist/`.
- `bun run build` then `bun tools/serve.ts 8181` (background) → `curl -sI http://127.0.0.1:8181/` → 200; curl the bundle path referenced by `dist/index.html` → 200; `ls assets | head -1` → curl `http://127.0.0.1:8181/assets/<that file>` → 200. Kill the server.
- `grep -c importmap dist/index.html` → **0** (importmap gone from source; build has nothing to pass through).
- `grep -rn "vendor/" index.html js tests tools` → no hits.

- [ ] **Step 8: Commit**

```bash
git add tools/serve.ts index.html tests/smoke.test.js tests/integration.test.js package.json
# vendor/ and tools/serve.mjs deletions are already staged by git rm
git commit -m "feat: serve dist via Bun.serve — importmap and vendor/ removed"
```

---

### Task 4: js → TS (pure modules: data, sim, quality)

**Files:**
- Rename+type: `js/data.js` → `js/data.ts`, `js/sim.js` → `js/sim.ts`, `js/quality.js` → `js/quality.ts` (`git mv` then edit)
- Modify (paths only, if referenced): any test/js file with hardcoded `'data.js'`/`'sim.js'`/`'quality.js'` path strings (grep first — module imports use `.js` SPECIFIERS and do NOT change per P1)

**Interfaces:**
- Consumes: nothing new.
- Produces: the typed contract every later task imports — `js/data.ts` exports (`COPY`, `BODIES`, `SCALE`, `SELECTOR_ORDER`, `texturePath()`, `buildCardData()` …) with identical runtime shapes; importers keep `'./data.js'` specifiers.

- [ ] **Step 1:** `git mv` the three files.
- [ ] **Step 2:** Type each file (strict, zero `any`): annotate exports, params, returns, and non-inferred locals. `data.ts`/`sim.ts` are pure (no DOM/three); `quality.ts` uses DOM/navigator — types come from tsconfig libs. No behavior edits: constants, copy strings, and logic stay byte-identical apart from annotations.
- [ ] **Step 3:** `grep -rn "data\.js\|sim\.js\|quality\.js" tests/ js/ tools/ | grep -v "from '"` → update any hardcoded path strings (e.g., a guard reading source text by path). Module import specifiers (`from './data.js'`) stay as-is.
- [ ] **Step 4:** `bun run typecheck` → exit 0 (three files now checked; remainder still allowJs-unchecked).
- [ ] **Step 5:** `bun run test` → **53 pass / 0 fail**.
- [ ] **Step 6:** Commit — `git commit -am "chore: data, sim, quality → strict TypeScript"`.

---

### Task 5: js → TS (rendering core: scene, planets, sun, rings, starfield, belt, orbits, postfx)

**Files:**
- Rename+type: the eight listed `js/*.js` → `js/*.ts`
- Modify (same commit, path syncs): `tests/corona.test.js` (mirror reads `js/sun.js` → `js/sun.ts`), `tests/data.test.js` (SUN_HIT_RADIUS guard reads `js/planets.js` → `js/planets.ts`)

**Interfaces:**
- Consumes: Task 4's typed `data.ts`/`sim.ts`.
- Produces: typed rendering modules; GLSL in `sun.ts` and bloom constants in `postfx.ts` byte-identical (invariants 5/6 — this wave renames, it does not retune).

- [ ] **Step 1:** `git mv` the eight files.
- [ ] **Step 2:** Type each (zero `any`): three imports typed via `@types/three@0.187.0`; shader-uniform bags get explicit interfaces (this is where `any` temptation lives — friction → owner ruling, never silent `any`); `InstancedMesh`/`Points`/material generics per @types/three.
- [ ] **Step 3:** Sync guard paths in the SAME commit: corona mirror source path → `js/sun.ts`; data guard source path → `js/planets.ts`. GLSL expression mirrors and regexes unchanged (invariant 6). Also grep for any other `sun.js`/`planets.js` path strings in tests/ and update.
- [ ] **Step 4:** `bun run typecheck` → exit 0.
- [ ] **Step 5:** `bun run test` → **53 pass / 0 fail** (corona + guard tests prove the path syncs).
- [ ] **Step 6:** Commit — `git commit -am "chore: rendering modules → strict TypeScript (mirror/guard paths synced)"`.

---

### Task 6: js → TS (orchestration: director, ui, main) — codebase fully typed

**Files:**
- Rename+type: `js/director.js` → `.ts`, `js/ui.js` → `.ts`, `js/main.js` → `.ts`
- `APP_VERSION` stays `'1.1.0'` in this task (Task 9 bumps it).

**Interfaces:**
- Consumes: Tasks 4–5 typed modules.
- Produces: **first whole-codebase typecheck** — after this task every file under `js/` is `.ts`, so `bun run typecheck` covers everything at once.

- [ ] **Step 1:** `git mv` the three files.
- [ ] **Step 2:** Type each (zero `any`): DOM event handlers, selector API (`setBodySelectHandler`/`setActiveBody`/`closeSelectorPanel`), director tour state, main.js wiring + frame loop. Allocation-free loop and change-gated DOM sync preserved verbatim.
- [ ] **Step 3:** `bun run typecheck` → **exit 0 across the whole codebase** (Review Focus 5 gate). Any `any` found here is fixed properly or escalated — not silenced.
- [ ] **Step 4:** `bun run test` → **53 pass / 0 fail**.
- [ ] **Step 5:** Commit — `git commit -am "chore: director, ui, main → strict TypeScript — codebase fully typed"`.

---

### Task 7: tests → TS

**Files:**
- Rename+type: all eight `tests/*.test.js` → `tests/*.test.ts`
- Imports STAY `node:test` + `node:assert/strict` (owner ruling; P2 proves bun runs them). Helper imports already point at `'../tools/serve.js'` (Task 3).

**Interfaces:**
- Consumes: fully typed `js/` + `tools/serve.ts`.
- Produces: typed test suite; `bun run test` discovery must still find all 8 files.

- [ ] **Step 1:** `git mv` the eight files.
- [ ] **Step 2:** Type each (zero `any`): puppeteer ships its own types; annotate helper returns (`startServer(): Promise<{ server: { close(): void }, origin: string }>`), guard-file readers (typed `fs` reads), and any unannotated locals. Do NOT change assertions or test logic.
- [ ] **Step 3:** Path-constant audit: `grep -rn "\.mjs\|\.js'" tests/ | grep -v "from '"` → update references to renamed files. NOTE: `assets.test` references to `tools/build-assets.mjs` stay until Task 8 (that rename happens there) — record it in the report if present.
- [ ] **Step 4:** Discovery check: `bun run test` → output must read **"Ran 53 tests across 8 files"** (bun discovers `*.test.ts` under the dir arg — if discovery misses files, pin explicit globs in the test script and report).
- [ ] **Step 5:** `bun run typecheck` → exit 0 (tests now in the checked program).
- [ ] **Step 6:** Commit — `git commit -am "chore: tests → TypeScript (node:test APIs retained)"`.

---

### Task 8: Tools finish + repo fmt + quality gates + zero-any/zero-js guards

**Files:**
- Rename+type: `tools/build-assets.mjs` → `tools/build-assets.ts` (behavior frozen; sharp import; package.json `build:assets` script → `bun tools/build-assets.ts`)
- Create: `tests/migration.test.ts` (new guard tests)
- Modify: `bunfig.toml` (append `[fmt]` section), `tests/assets.test.ts` (path constant for build-assets), any guard broken by fmt (same commit)

**Interfaces:**
- Consumes: fully typed codebase (Tasks 4–7).
- Produces: green `bun run typecheck` + `bun run lint` + `bun fmt --check` (code scope); two new guard tests; suite = **55 tests / 9 files** (53 + 2 guards).

- [ ] **Step 1: Port build-assets** — record the no-arg baseline output first (`bun tools/build-assets.mjs` — capture stdout/exit), then `git mv` → `.ts`, type it (zero `any`; sharp types ship with sharp or via @types — report which), update the package.json script, update `tests/assets.test.ts`'s path constant, rerun the no-arg command → output/exit identical to baseline. (Do NOT run the full asset pipeline — it needs network; the no-arg parity check is the gate.)
- [ ] **Step 2: fmt config** — append to `bunfig.toml`:

```toml
[fmt]
singleQuote = true
printWidth = 80
```

Verify: a temp single-quote sample passes `bun fmt --check`; if the `singleQuote` key is ignored (sample fails), STOP and report for owner ruling — do NOT flip ~188 KB of quotes unilaterally (P7).
- [ ] **Step 3: Repo fmt pass — CODE SCOPE ONLY** (markdown excluded to protect verbatim pins — Review Focus 4): `bun fmt js tests tools css index.html`. Then `bun run test` → green; if fmt reflow broke a source-grep guard (regexes vs formatting), fix the guard regex in the SAME commit.
- [ ] **Step 4: Lint green** — `bun run lint` → 0 errors (fix violations properly; `typescript/no-explicit-any` is error per bunfig). Compare against the Task 1 baseline.
- [ ] **Step 5: Guard tests (red-green proven)** — create `tests/migration.test.ts`:
  - `no explicit any in TS sources`: read every `js/*.ts`, `tests/*.ts`, `tools/*.ts` (skip this guard file itself); assert zero matches of `/:\s*any\b/`, `/\bas\s+any\b/`, `/<any>/`.
  - `no .js sources remain`: glob `js/`, `tests/`, `tools/` for `*.js` → assert empty.
  - RED proof: temporarily inject `const tmp: any = 1;` into one js file → run the any-guard → must FAIL → revert → PASS. Record both outputs in the report.
- [ ] **Step 6: Full gates** — `bun run typecheck` exit 0; `bun run lint` 0 errors; `bun fmt --check js tests tools css index.html` clean; `bun run test` → **55 pass / 0 fail, "Ran 55 tests across 9 files"**.
- [ ] **Step 7: Commit** — `git commit -am "chore: quality gates green — fmt config, build-assets port, zero-any/zero-js guards"`.

---

### Task 9: Docs + version

**Files:**
- Modify: `README.md`, `AGENTS.md`, `DESIGN.md`, `js/main.ts` (`APP_VERSION` → `'2.0.0'`)

**Interfaces:**
- Consumes: the finished repo reality.
- Produces: docs consistent with the amended invariants (spec's amendments table); version 2.0.0; verbatim pins intact.

- [ ] **Step 1: README** — rewrite: quick start (`bun install` → `bun run dev`/`bun run serve`/`bun run build`), commands (typecheck/lint/fmt/test), testing section (single runner: `bun run test` wrapper form; raw-`bun test` footgun note; build-first wrapper), deploy section (workflow runs quality gates, builds `dist/`, Pages serves the dist artifact; keep the enablement/404 caveat). **KEEP VERBATIM:** the positioning line and the attribution blockquote (byte-identical — verify by grep before/after).
- [ ] **Step 2: AGENTS.md** — commands block (bun-only); architecture map (`js/*.ts` 14 modules, `tests/*.test.ts` 9 files / 55 tests, `tools/*.ts` 3, `dist/` gitignored, `tsconfig.json`, `bunfig.toml`); invariants: **#9 narrowed** (tests import `node:test`+`node:assert/strict` — the "never bun:test" rule STANDS; runner is bun only; `node --test` no longer run; wrapper `--timeout 300000` stays), **#10 transformed** (relative bundle/css/assets; importmap gone), **#13 amended** (build required — `bun run build` → `dist/`; zero runtime dependencies — bundle embeds three); SwiftShader note stays; test counts updated to actual (9 files / 55 tests — verify by grep).
- [ ] **Step 3: DESIGN.md sync** (invariant 1) — grep-identified candidates, each read in context before rewriting: line ~6 ("three.js vendored locally" → npm `three@0.187.0` bundled at build; the copied folder is `dist/`), line ~27 (import-maps browser-floor parenthetical → ES modules), lines ~46–47 (runtime third-party deps → three bundled at build time; still same-origin, zero runtime deps), line ~57 ("No build step, no bundler" → build step exists via `bun build`; no runtime npm deps stands), lines ~75–76 (npm-pack vendoring + import map → npm registry pin in `bun.lock`, bundled; MIT). Sweep for any remaining `vendor/`/`import map`/`npm` references and sync them. Keep DESIGN.md's voice; do not touch the attribution line (~164).
- [ ] **Step 4:** `APP_VERSION` → `'2.0.0'` in `js/main.ts`.
- [ ] **Step 5: Verify** — greps: positioning line verbatim in README+AGENTS; attribution byte-identical (diff the blockquote against `git show HEAD~n:README.md` version or sha compare); no stale `dual-runner|node --test|npm |8080|vendor/three|import map` in README/AGENTS/DESIGN; `bun run test` → **55/55**.
- [ ] **Step 6: Commit** — `git commit -am "docs: bun-only TS reality — README/AGENTS/DESIGN sync, v2.0.0"`.

---

### Task 10: Deploy — quality-gated workflow, push, live verification

**Files:**
- Modify: `.github/workflows/pages.yml`
- No other file changes; `dist/` is never committed.

**Interfaces:**
- Consumes: everything above.
- Produces: live site serving `dist/` with quality gates; the wave's completion evidence.

- [ ] **Step 1: Rewrite `pages.yml`** (pinned — quality job gates deploy; configure-pages@v5 kept ahead of upload as in the current file; setup-bun pins 1.5.0 because runners lack bun):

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
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: "1.5.0"
      - run: bun install --frozen-lockfile
      - run: bun run typecheck
      - run: bun run lint
      - run: bun fmt --check js tests tools css index.html
      - run: bun run test

  deploy:
    needs: quality
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: "1.5.0"
      - run: bun install --frozen-lockfile
      - run: bun run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

Note: puppeteer's postinstall downloads Chrome on the runner (trustedDependencies already covers it); tests pass `--no-sandbox`. If the run goes red for runner-infra reasons (not code), capture `gh run view <id> --log-failed` and report — one rerun permitted if plainly transient.

- [ ] **Step 2: Commit** — `git add .github/workflows/pages.yml && git commit -m "ci: quality-gated Pages deploy serving dist"`.
- [ ] **Step 3: Push protocol** (transport pinned from the last wave): remote is HTTPS + gh credential helper. `git fetch origin && git merge-base --is-ancestor origin/main main` → must be ancestor; then `git push origin main`. NEVER force-push; if rejected → STOP and report. Confirm `git log --oneline origin/main..main` empty afterward.
- [ ] **Step 4: Watch** — `gh run list --repo thomaschampagne/ai-sandbox-solar-system --branch main --limit 3` → `gh run watch <id> --repo thomaschampagne/ai-sandbox-solar-system --exit-status` (generous timeout; quality job includes the full suite — expect several minutes; re-check with `gh run view` at short intervals if the watch call times out first).
- [ ] **Step 5: Live verification** (ALL must pass; capture actual outputs in the report):
  - `curl -sI https://thomaschampagne.github.io/ai-sandbox-solar-system/` → HTTP 200.
  - Deployed html: `curl -s <root> | grep -c importmap` → **0**; bundle ref relative (`./index-*.js`); `grep -cE '(src|href)="/' ` → **0** absolute refs (Review Focus 2).
  - Bundle: extract its name from the deployed html, curl → 200, and `grep -c '2\.0\.0'` ≥ 1 (APP_VERSION shipped); best-effort `grep -c 'REVISION'` ≥ 1 (three r187 marker, Review Focus 1).
  - CSS: curl the deployed hashed `.css` → 200.
  - Asset: `ls assets | head -1` → curl `https://thomaschampagne.github.io/ai-sandbox-solar-system/assets/<file>` → 200.
- [ ] **Step 6: Report** — run id + conclusion, every curl status line, greps, and the wave-completion summary to the controller.

---

## Execution notes (controller-side, not tasks)

- Gate per task: implementer report + fresh reviewer dispatch (model-pinned) + controller diff-read where the task touches pinned surfaces. Fix rounds go back to the same implementer session.
- Escape hatches live in Global Constraints and per-task steps: `any` friction, fmt-key refusal, port-exposure fallback, push rejection, red runner infra. Use them cleanly; never improvise around a pin.
- The whole wave pushes in Task 10's single push (Tasks 1–9 commit locally only).