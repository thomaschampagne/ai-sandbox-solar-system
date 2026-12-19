# TypeScript migration — bun-native toolchain, strict TS, bundled dist

Date: 2026-12-19 · Status: **APPROVED** (owner, 2026-12-19 — "yes go for it I trust you"; node-API clarification incorporated above) · Author: controller, with owner
Binding priors: `DESIGN.md` (binding; amended in-wave per its own sync rule),
`docs/superpowers/specs/2026-12-19-exhibit-expansion-design.md`, `AGENTS.md` (invariants
9/10/13 amended here — see table). Prior wave complete and deployed: `main` @ `907d15c`,
live at https://thomaschampagne.github.io/ai-sandbox-solar-system/.

## Intent and why

Owner directive (2026-12-19, verbatim):

> Fully migrate project to typescript through bun 1.5.0. Format, Lint code using bun 1.5.0,
> package dist with bun also. Use bun best practice. Make all with bun !!

Follow-up ruling (verbatim):

> Need typescript code. No any. Basic ts linting. Forget node once for all

And: "Is it possible to serve a dist easily with github pages?" → controller answer: yes —
Actions-based Pages serves whatever artifact is uploaded; the existing workflow gains a
build step and `path: dist`. Owner then confirmed both recommended choices:
**npm three@0.187.0 + @types/three@0.187.0 (vendor/ deleted)** and **same execution mode
as the last wave** (SDD subagent-driven on `main`, model-pinned, TDD, review gates).

Clarification (verbatim, received after the first doc draft):

> Use node api for testing btw. Forgetting node is actually do not use node anymore for
> build, run etc... by you can use node api in code cause they set some standards

Reading: "forget node" is a **toolchain-level** ruling — node is not an executor for
build/run/test commands. `node:` **standard-library APIs remain allowed in code and
tests, because they set standards** — tests specifically keep `node:test` +
`node:assert/strict` (bun 1.5.0 runs them; proven in the prior wave's Task 4, 52/52).

Why: the owner wants the entire codebase typed (strict, no `any`), formatted/linted/
bundled/served by bun 1.5.0's built-in tooling, and shipped as a bundled `dist/` — with
node compatibility deliberately abandoned. Bun is the one and only toolchain.

## Settled by owner (not relitigated in planning)

1. TypeScript everywhere: 14 js modules, 8 test files, 2 tools scripts.
2. No `any` — strict typing; escapes need an owner ruling.
3. Basic TS linting (bun lint, bunfig config).
4. Node forgotten at the TOOLCHAIN level: no node for build/run/test commands
   (`node --test` as a command dies); `node:` standard-library APIs stay allowed in
   code/tests — tests keep `node:test` + `node:assert/strict` (owner clarification:
   "use node api for testing"; they "set some standards").
5. Format + lint + bundle + serve + test: all via bun 1.5.0.
6. three.js: npm `three@0.187.0` + `@types/three@0.187.0` (exact match with vendored
   r187 — zero API drift); `vendor/` deleted; import map disappears.
7. Pages serves `dist/` through the existing Actions workflow.
8. Execution: SDD subagent-driven on `main`; subagents pinned to
   `llamacpp/qwen4-35b-a3b`.

## Goals

1. **Full TS migration** — every source, test, and tool file is `.ts`; `tsc --noEmit`
   green under `strict`.
2. **Zero `any`** — no explicit `any`, no unjustified `@ts-expect-error`; enforcement via
   tsconfig + lint rule where bun lint can express it, review otherwise.
3. **bun-native quality gates** — `bun run typecheck`, `bun lint`, `bun fmt --check`,
   `bun run test` all green; config lives in `bunfig.toml` (`[lint]`, `[fmt]`).
4. **Bundled dist** — `bun run build` produces `dist/` (single ESM bundle embedding three
   + addons, plus index.html, css, assets); Pages serves it; behavior identical to today's
   site.
5. **Bun.serve dev/test flow** — serve tool rewritten on `Bun.serve`; `bun run serve`
   builds-then-serves `dist/` on 8181; tests use the same tool (they always exercise the
   shipped artifact); `--watch` dev loop available.
6. **Bun-only-toolchain docs** — README/AGENTS.md/DESIGN.md rewritten to bun-only reality;
   AGENTS.md invariants 9/13 amended per the table below; `APP_VERSION` → `2.0.0`.

## Non-goals / anti-goals

- No visual, shader, behavior, or copy changes. Attribution stays verbatim; bloom
  constants and the corona envelope stay pinned (GLSL travels with its file,
  byte-identical).
- No new bodies; no selector/spec/tour changes.
- No runtime dependencies: `three` is bundled at build time; the shipped site fetches
  only bundle + assets + css + html.
- No node as an EXECUTOR — not even as a fallback (`node --test` as a command is
  dropped). `node:` standard-library API imports in code/tests are fine and stay
  (they set standards).
- No new runtime third-party libraries (bun built-ins only).

## Constraints (surviving invariants)

- COPY-only strings (`js/data.ts` `COPY`); pointer-events discipline (sole exception
  `#selector` / `#selector-toggle`); allocation-free frame loop; bloom constants pinned
  (threshold 0.85); corona envelope + mirror test synced in the same commit as any GLSL
  change (paths follow the rename); `SUN_HIT_RADIUS = 10` guard; fixed ten-body set;
  puppeteer flags `--no-sandbox --enable-unsafe-swiftshader`; conventional commits;
  port 8181; subagent model pin.
- Relative-URL safety survives the transformation: `dist/index.html` references
  bundle/css/assets relatively; the app must work under the Pages subpath
  `/ai-sandbox-solar-system/`.
- `bun run test` keeps `--timeout 300000` (bun's 5 s per-test default is unchanged; raw
  `bun test tests/` still fails 17/53 — a documented footgun).
- DESIGN.md stays binding; contradictions are synced in-wave.

## Target architecture

```
solar-system/
├── index.html            # source template; import map REMOVED; build rewrites script refs
├── css/style.css         # content unchanged; copied into dist
├── assets/               # textures; copied into dist
├── js/*.ts               # 14 modules, strict TS; bare 'three' imports resolve via node_modules
├── tests/*.ts            # node:test + node:assert (owner: node APIs for testing); exercise dist via the serve tool
├── tools/serve.ts        # Bun.serve; keeps the createServer contract tests import;
│                         #   CLI port arg, default 8181 (retires the carried 8080-default minor)
├── tools/build-assets.ts # behavior frozen (sharp under bun, proven in prior wave Task 4)
├── tools/build.ts        # NEW: bun build orchestration + static copies (html/css/assets)
├── tsconfig.json         # strict, noEmit, bundler resolution, DOM libs
├── bunfig.toml           # [lint] + [fmt] sections (via `bun lint --init` / `bun fmt --init`)
├── dist/                 # build output — gitignored
└── .github/workflows/pages.yml   # quality gates → build → deploy (artifact path: dist)
```

- **Build**: `bun run build` → `tools/build.ts`: `bun build js/main.ts --target browser
  --outdir dist --production --sourcemap=linked` (exact flags settled in the plan) +
  copy `css/`, `assets/`, and produce `dist/index.html` (script ref → bundle, import map
  dropped). Whether bun 1.5.0 bundles an HTML entry natively or the copy step must rewrite
  it is a plan-stage probe; both outcomes are "all with bun".
- **Type-check**: `bun run typecheck` → `tsc --noEmit`. Critical fact: `bun build`
  *strips* types and never checks them — this gate is bun's documented companion practice
  (typescript as a devDependency, executed under bun).
- **Lint/fmt**: `bun lint` + `bun fmt` configured via `bunfig.toml`.
- **Serve/test**: `tools/serve.ts` exposes `createServer(...)` (same role as today:
  smoke + integration tests import it, ephemeral ports) on `Bun.serve`, serving `dist/`
  after ensuring a fresh build; CLI `bun tools/serve.ts [port]` defaults to 8181.
  `bun run serve` = build + serve; `bun run dev` = watch loop (`bun build --watch`).
- **CI/deploy**: `pages.yml` gains `oven-sh/setup-bun@v2` (pinned 1.5.0 — runners lack
  bun) → `bun install --frozen-lockfile` → a quality job (typecheck, lint, fmt check,
  test) → a deploy job (`needs:` quality; build; `upload-pages-artifact` with
  `path: dist`; `configure-pages`/`deploy-pages` unchanged). Deploys only when green.

## Approaches considered (decision record)

### three.js — npm exact-match (owner chose)
- Vendored r187 + hand-written `.d.ts`: rejected — more work, weaker typing, and "no any"
  is hard to honor against self-made declarations.
- **Chosen: npm `three@0.187.0` + `@types/three@0.187.0`** — exact match with the
  vendored r187 means zero API drift on the eight bare-specifier imports in use
  (OrbitControls + the postprocessing chain). DevDependency (build-time only); the
  bundle embeds it, so the shipped site stays dependency-free. Import map + `vendor/`
  are deleted.

### Type-checking — `tsc --noEmit` gate
- Relying on `bun lint` alone: rejected — bun build/lint do not perform full type
  checking; type errors would ship invisibly. `tsc --noEmit` under bun is the
  best-practice companion. Chosen.

### Tests — node:test API, bun runner (owner clarification)
- Owner: "use node api for testing" + node APIs "set some standards" → test files keep
  `node:test` + `node:assert/strict` imports (bun 1.5.0 runs them — proven in the prior
  wave: 52/52 under bun with node:test imports). The `bun:test` migration is WITHDRAWN;
  AGENTS.md invariant 9's API rule ("never import bun:test") **stands**.
- What dies is only the dual-runner **command** requirement: `node --test` is no longer
  run; `bun run test` (wrapper, `--timeout 300000`) is the single runner.
- Test migration is therefore mechanical: `.js` → `.ts` + type annotations; assertions
  stay `node:assert/strict`. **All 53 tests are preserved — no coverage lost.** A
  zero-`any` guard test may be added for the new invariant.
- Typing consequence: `@types/node` (node: API types) and `@types/bun` (Bun.serve etc.
  in tools) become devDependencies; tsconfig wires them.

### Serve — Bun.serve rewrite
- The node-API allowance does not flip this: serving is the "run" side, governed by the
  owner's all-bun / bun-best-practice rulings. Porting `node:http` code to TS verbatim:
  rejected on that basis. Bun.serve
  is simpler and native; the `createServer` contract tests rely on is preserved (exact
  shape settled in the plan), CLI default becomes 8181 (retires the carried-over
  `serve.mjs` 8080 default).

### Dev/test flow — build-then-serve
- On-the-fly transpiling dev server: rejected — browsers cannot execute `.ts`; a
  transpile-on-request shim is hacky and would let tests pass against something that is
  not what ships. **Chosen: `bun run serve` builds fresh, then serves `dist/`** — tests
  always exercise the shipped artifact. Dev loop via `bun build --watch`.

### Strictness knobs — basic, per owner
- `strict: true` + explicit-`any` ban. `noUncheckedIndexedAccess` stays OFF by default
  (it would churn array-heavy code; owner can toggle later). "Basic ts linting" honored:
  bun lint's built-in rule set + minimal config.

### Dependency placement — everything in devDependencies
- `three`, `@types/three`, `typescript`, `@types/node`, `@types/bun`, `puppeteer`,
  `sharp` all devDependencies:
  node_modules is build-time only; the shipped runtime has zero dependencies.
  `trustedDependencies`/`allowScripts` unchanged (puppeteer).

## Invariant amendments (binding — owner approves via this doc)

| # | Today (AGENTS.md) | After this wave |
|---|-------------------|-----------------|
| 9 | Dual-runner commands; "never import bun:test" | **Narrowed**: the API rule STANDS — tests import `node:test` + `node:assert/strict` (owner: node APIs set standards); the runner narrows to bun — `bun run test` (wrapper, `--timeout 300000`) is the single command; `node --test` is no longer run; raw `bun test` still fails (5 s default) — documented footgun |
| 10 | Relative URLs (import map / vendor paths) | **Transformed, survives**: bundle/css/assets/html all relative; import map gone (bundler resolves at build time) |
| 13 | No build step, no runtime dependencies | **Amended**: build required (`bun run build` → `dist/`); zero runtime dependencies (bundle embeds three; the site fetches bundle + assets only) |
| 1 | DESIGN.md binding | Unchanged — DESIGN.md synced in-wave where it contradicts reality |

All other invariants (2–8, 11–12) survive verbatim; path references in docs update with
the rename (`js/*.js` → `js/*.ts`, `tools/*.mjs` → `tools/*.ts`).

## Migration strategy (pipeline-before-code; suite green at every stage)

1. **Scaffold** — tsconfig, dependencies (three/@types/three/typescript), bunfig
   `[lint]`/`[fmt]` via `--init`, new scripts (`typecheck`, `lint`, `fmt`, `build`,
   `dev`). No source changes yet; suite green (still .js).
2. **Build + serve pipeline** — `tools/build.ts` bundles the current `.js` sources
   (bun build resolves bare `three` from node_modules regardless of the import map);
   serve tool → Bun.serve over `dist/`; `dist/` gitignored; tests switch to exercising
   dist; import map + `vendor/` removed. Suite green against the built artifact.
3. **js modules → `.ts`** — mechanical rename + typing; zero behavior change. The corona
   mirror test and every static guard follow renamed paths in the same commit.
4. **Tests → `.ts`** — mechanical rename + type annotations; imports STAY
   `node:test`/`node:assert/strict`; 53 tests preserved; static guards follow renamed
   paths; a zero-`any` guard test may be added.
5. **Tools → `.ts`** — `build-assets.ts` (behavior frozen), `build.ts`, `serve.ts`.
6. **Repo-wide fmt pass + gates** — `bun fmt` as a dedicated gated step (if formatting
   breaks source-grep guards, guard or exclusion updates land in the same commit —
   never red); `bun lint`, `bun run typecheck`, `bun fmt --check` green; zero-`any`
   audit.
7. **Docs + version** — README/AGENTS.md/DESIGN.md synced to the amended invariants;
   `APP_VERSION` → `2.0.0`; AGENTS.md architecture map + commands rewritten.
8. **Live deploy verification** — workflow green (quality gates pass on the runner);
   `dist` served; curls + live behavior checks under the `/ai-sandbox-solar-system/`
   subpath; relative-URL confirmation in the deployed artifact.

TDD applies wherever a stage changes behavior; pure renames are verified by suite-green
plus diff review. Any stage that cannot reach green stops for a ruling — nothing is
force-landed.

## Risks and escape hatches

1. **`any` friction** (three typings, shader-uniform bags, DOM event handlers): if
   genuinely unavoidable → stop and report for an owner ruling. Never silently `any`;
   never an unjustified `@ts-expect-error`.
2. **bun fmt vs static guards** (tests grep css/js source text): fmt runs as a dedicated
   gated stage; breakage is fixed in the same commit (guard update or exclusion).
3. **bun build HTML-entry behavior on 1.5.0 unknown**: probed in stage 2; fallback is an
   explicit copy+rewrite step in `tools/build.ts` (still all-bun).
4. **@types/three gaps**: same ruling path as risk 1 — report, don't paper over.
5. **Subpath regressions** (bundle/asset URLs under the Pages subpath): stage-8 live
   verification with greps of the deployed artifact.
6. **SwiftShader tier drift during migration runs**: tolerated per invariant 11 (lenient
   thresholds; not a flake to "fix").

## Success criteria (verifiable)

- `bun run typecheck`, `bun lint`, `bun fmt --check`, `bun run test` all green (53
  preserved tests + any new guards, bun only).
- Zero `: any` / `as any` / `<any>` in source and tests (grep gate or lint rule).
- No node **execution** anywhere in the toolchain/scripts/workflow (bun only); `vendor/`
  gone; import map gone. Tests still import `node:test`/`node:assert/strict` (the
  standards-API rule holds).
- `bun run build` produces `dist/`; the Pages workflow serves it; the live URL is
  behavior-identical (curls + smokes against dist).
- Docs consistent: README/AGENTS.md/DESIGN.md describe the bun-only, build-required
  reality; `APP_VERSION = '2.0.0'`.
- Conventional commits; clean tree; live deploy verified.

## Open items for the plan (probes, not decisions)

- bun build HTML-entry behavior on 1.5.0 (native rewrite vs explicit copy step).
- bun lint's native expressiveness for explicit-`any` (built-in rule vs plugin vs
  tsconfig-only enforcement + grep guard).
- Exact `bunfig.toml` `[fmt]`/`[lint]` keys (scaffold via `--init`).
- `createServer`/Bun.serve port-contract shape for the test helpers.
- Exact tsconfig compiler-options list; sourcemap choice (linked proposed).
- Test-file split across tasks (which of the 8 files per task).

## Approval

- [x] Owner approval of this design doc (including the invariant-amendments table) — 2026-12-19: "yes go for it I trust you".

On approval: invoke the writing-plans skill → implementation plan → SDD execution
(same mode as the last wave).