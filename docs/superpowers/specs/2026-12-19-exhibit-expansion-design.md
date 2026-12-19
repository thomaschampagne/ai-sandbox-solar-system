# Exhibit expansion — selector, specs, sun selection, bun, docs, Pages

Date: 2026-12-19 · Status: draft (builder check pending) · Author: controller, with owner
Binding prior spec: `DESIGN.md` (unchanged for existing behavior). Prior plan: `docs/superpowers/plans/2026-12-18-solar-system.md`.

## Intent and why

Owner checklist (2026-12-19), eight items: (1) audit visible bodies — is Pluto missing?
(2) add a planet selector list; (3) add more planet specs details; (4) the Sun cannot be
selected — it should be; (5) convert the project to bun (bun 1.5.0 on the system);
(6) write a nice README.md — the project is an "AI Basalt x Qwen4-35B-A3B-NVFP4 test
project"; (7) write AGENTS.md; (8) deploy on the owner's GitHub as a 3D app accessible via
GitHub Pages.

Why: the exhibit ships to a museum screen and the public web. The owner wants
navigability (jump to any world without hunting for it), teaching depth (real specs on
the cards), complete interaction (the Sun is selectable like everything else), a modern
toolchain (bun), honest project positioning, and a one-click public deploy.

## Audit answer (item 1 — settled)

Visible bodies today: Sun + Mercury…Neptune (all eight planets) + the Moon — ten entries.
**Pluto is out by owner ruling** ("If pluton not in solar system dont put it": it is
classified a dwarf planet, not a planet). The asteroid belt is decorative geometry, not a
selectable body. No bodies are added by this design.

## Goals

1. **Selector list** (form B, below): every body — Sun first, then `PLANET_ORDER`, then
   the Moon — reachable by one tap; tap flies the camera (existing takeover/fly-to
   semantics) and opens the info card.
2. **Richer specs**: each info card grows from 4 to ~8 stat rows (real astronomical
   values), still with epithet/blurb/fun fact; the phone bottom-sheet scrolls.
3. **Sun selectable**: a tap on the Sun flies to it and opens its card; the selector
   lists it; hint copy covers it.
4. **bun toolchain**: `package.json` scripts (`test`, `serve`, `build:assets`) run under
   bun; test files stay dual-compatible so `node --test tests/` remains green.
5. **README.md rewritten** around the owner's positioning line; **AGENTS.md added** as
   the repo's agent-facing conventions doc.
6. **GitHub Pages**: relative-path safety verified, ready-made Actions workflow, README
   publishing section.

## Non-goals / anti-goals

- No new bodies (Pluto ruled out); no shader or visual redesign; no change to pinned
  quality/bloom/MSAA values; no change to tour choreography beyond existing fly-to.
- No build step introduced — Pages serves the static folder as-is.
- No rewrite of the 45 existing tests to `bun:test` (dual-compat instead).
- The attribution string stays verbatim everywhere (CC BY 4.0 Solar System Scope +
  three.js examples + three.js MIT).

## Constraints

- `DESIGN.md` stays binding for everything it covers; human-visible copy lives in
  `js/data.js` `COPY`; the frame loop stays allocation-free; UI overlays stay
  `pointer-events: none` except their own controls; the phone ≤700 px bottom band
  (hint + credits + info card) gains no new element.
- Every runtime URL stays relative (`./js`, `./vendor`, `assets/…`) so the app works
  under a GitHub Pages subpath.
- Tests must pass under **both** `bun test` and `node --test tests/`.
- Serve default port is **8181** (the owner's working-tree edit to `package.json`,
  adopted here and in docs).
- Process: subagents pinned to model `llamacpp/qwen4-35b-a3b`.

## Approaches

### Selector form factor — owner delegated the choice ("Choose best") → B

```
┌─────────────────────────┬───────┐
│                         │ ● Sun │
│       3D canvas         │ ● Mercury │
│                         │ ● Venus │
│                         │ ● Earth … │
└─────────────────────────┴───────┘
```

- **A — top-right dropdown:** smallest footprint on both form factors, but a museum
  visitor never sees the list exists; one extra tap to discover. Rejected.
- **B — right-edge rail, collapsible on phone:** always-visible affordance (kiosk
  discoverability), names + accent dots double as a legend; at ≤700 px it collapses to
  a top-right button opening an overlay panel, so the crowded phone bottom band stays
  untouched. **Chosen.**
- **C — bottom chip strip:** thumb-friendly, but stacks a third element onto the bottom
  band that already caused overlap trouble in review. Rejected.

### Toolchain — dual-compat bun selected

- Full rewrite of tests to `bun:test`: rejected (breaks `node --test`, churns 45 tests).
- Scripts-only bun with no test-runner claim: rejected (not a conversion; owner has bun
  as the system toolchain).
- **Chosen:** scripts call bun (`bun test`, `bun tools/serve.mjs`, `bun tools/build-assets.mjs`);
  test files keep their `node:test` imports — bun 1.5.0 runs them (verified: 11/11 on the
  pure suites), and the Chrome suites are verified under bun during implementation. If
  puppeteer misbehaves under bun, that is reported back for an owner ruling, not silently
  worked around. `bun install` lockfile committed; `sharp`/`puppeteer` import verified
  under bun; postinstall/trusted-dependency behavior checked during implementation.

### GitHub Pages — Actions workflow selected

`gh-pages` branch deploy rejected (history noise, manual step). Chosen: a
`.github/workflows/pages.yml` (checkout → upload-pages-artifact of the repo root →
deploy-pages) plus a README section; the owner enables Pages → "GitHub Actions" once.
Subpath safety: all asset/module URLs already relative (verified by grep at design time).

## Owner decisions (settled)

- Pluto out (ruling above).
- Selector form: delegated → B.
- README positioning verbatim: "AI Basalt x Qwen4-35B-A3B-NVFP4 test project".
- Serve port 8181 adopted from the owner's uncommitted edit.

## Left to the builder

- Rail/panel presentation: exact styling, the ≤700 px collapse breakpoint, panel
  z-order vs loader/info card, keyboard focusability (buttons), and Esc behavior while
  the panel is open (Esc is pinned as camera takeover — the builder decides and pins it
  with a smoke test whether an open panel consumes Esc first).
- The ~8 stat values per body (accurate astronomy; Sun and Moon get adapted rows, e.g.
  Sun: mass/gravity/composition/age instead of distance/moons).
- Hint copy wording for the selectable Sun.
- Sun hit-sphere placement (`planets.js` hit loop vs `sun.js`) and radius.
- bun compatibility fixes (trustedDependencies/postinstall), and any Chrome-suite fix.
- Workflow YAML details; README/AGENTS.md structure.
- Subpath verification method for Pages (nested local serve or grep-only, reasoned).

## Verification plan

- Selector smoke: desktop rail visible with ten rows; at 375 px the rail is hidden, the
  button visible, the panel opens, and a row tap yields focus + card; the existing
  pointer-events/overlay smoke tests stay green.
- Specs: `data.test.js` — every body has ≥8 stat rows with unique labels; smoke — the
  Earth card DOM renders ≥8 stat rows.
- Sun: smoke — a tap at the Sun's projected screen position (existing tap-harness
  technique) yields `getState().focus === 'sun'`; the selector's Sun row flies.
- Toolchain: `bun test` full suite green **and** `node --test tests/` green.
- Pages: no absolute asset URLs; workflow YAML sane; README instructions accurate.
- The whole existing suite (45 tests + additions) stays green under both runners.
- Docs: owner review.