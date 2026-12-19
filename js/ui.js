/**
 * js/ui.js — the exhibit's DOM chrome: loader overlay, tour title card,
 * focus info card, hint pill, credit line, body selector (rail + phone
 * toggle), resume overlay, and the old-browser fallback card.
 *
 * Purity contract: the module top level is DOM-free — `node --test` imports
 * this file directly (shouldShowFallback must stay callable in node). Every
 * element is created inside initUI(), which main.js calls once with the
 * #ui root and the COPY block.
 *
 * Pointer-events discipline (controller ruling 1, refined by Task 3): #ui
 * children stay pointer-transparent EXCEPT the selector's own controls —
 * rail/panel/toggle set `pointer-events: auto` in CSS; the canvas receives
 * every pointer event outside those controls (OrbitControls, the raw
 * takeover listeners, and T11's future raycasting all depend on it;
 * css/style.css sets `pointer-events: none` on #ui and .orbit-label, and no
 * element built here ever sets `auto` itself).
 *
 * All user-facing copy arrives via `copy` (js/data.js COPY) — no hardcoded
 * strings live in this file. buildCardData() hands out COPY's stats/keyStats
 * arrays BY REFERENCE: everything below is render-only and never mutates
 * card data. Info cards render `stats` as rows; title cards render
 * `keyStats` as chips (2–3, DESIGN.md pin).
 */

import { buildCardData, BODIES, SELECTOR_ORDER } from './data.js';

// ---------------------------------------------------------------------------
// Pure, DOM-free export
// ---------------------------------------------------------------------------

/**
 * True when the exhibit must show the old-browser fallback card instead of
 * starting 3D init: either capability is missing/false.
 *
 * @param {{webgl2?: boolean, importmap?: boolean}} env
 * @returns {boolean} true if either is false
 */
export function shouldShowFallback({ webgl2, importmap } = {}) {
  return !webgl2 || !importmap;
}

// ---------------------------------------------------------------------------
// Constants (timing only — no copy lives here)
// ---------------------------------------------------------------------------

const LOADER_FADE_MS = 600; // matches the #loader opacity transition in CSS
const HINT_FADE_MS = 6000;  // hint pill auto-fades after ~6 s (brief)

// ---------------------------------------------------------------------------
// Small DOM helpers (only reachable once initUI runs in a browser)
// ---------------------------------------------------------------------------

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function accentCss(hex) {
  return `#${(hex >>> 0).toString(16).padStart(6, '0')}`;
}

/** Render one body card. READ-ONLY over `data` (stats/keyStats arrays are shared). */
function renderCard(card, data, { withFunFact }) {
  card.replaceChildren();
  card.style.setProperty('--card-accent', accentCss(data.accentHex));
  card.appendChild(make('div', 'card-rule'));
  card.appendChild(make('h2', 'card-name', data.displayName));
  card.appendChild(make('p', 'card-epithet', data.epithet));
  card.appendChild(make('p', 'card-blurb', data.blurb));
  if (withFunFact) {
    const rows = make('dl', 'card-rows');
    for (const [label, value] of data.stats) {
      rows.appendChild(make('dt', null, label));
      rows.appendChild(make('dd', null, value));
    }
    card.appendChild(rows);
    if (data.funFact) card.appendChild(make('p', 'card-fact', data.funFact));
  } else {
    const chips = make('div', 'card-chips');
    for (const [label, value] of data.keyStats) {
      const chip = make('span', 'chip');
      chip.appendChild(make('span', 'chip-label', label));
      chip.appendChild(make('span', 'chip-value', value));
      chips.appendChild(chip);
    }
    card.appendChild(chips);
  }
}

// ---------------------------------------------------------------------------
// initUI
// ---------------------------------------------------------------------------

/**
 * Build the whole UI shell inside `root` (#ui) and return the exhibit's UI
 * API. Every method is idempotent where it matters and never touches the
 * DOM when the requested state already holds (no per-frame writes).
 *
 * @param {{root: HTMLElement, copy: object}} opts — `copy` is COPY from
 *   js/data.js; card payloads come from buildCardData() internally.
 */
export function initUI({ root, copy }) {
  if (!root) throw new Error('initUI needs the #ui root element');
  const ui = copy.ui;

  // --- loader overlay: title + thin progress bar + status line --------------
  const loader = make('div', 'overlay loader');
  loader.id = 'loader';
  loader.appendChild(make('div', 'loader-title', ui.title));
  const track = make('div', 'loader-track');
  const fill = make('div', 'loader-fill');
  track.appendChild(fill);
  loader.appendChild(track);
  loader.appendChild(make('div', 'loader-text', ui.loader));

  // --- title card (tour shots, bottom-left) ----------------------------------
  const titleCard = make('section', 'card title-card');
  titleCard.id = 'title-card';

  // --- info card (focused body, side panel / bottom sheet) -------------------
  const infoCard = make('section', 'card info-card');
  infoCard.id = 'info-card';

  // --- hint pill (bottom-center, auto-fading) --------------------------------
  const hint = make('div', 'hint');
  hint.id = 'hint';
  hint.hidden = true; // no text until setHint() picks the wording

  // --- credit line (bottom-right, exact attribution string) -------------------
  const credits = make('div', 'credits');
  credits.id = 'credits';
  credits.textContent = ui.credits;

  // --- resume overlay (COPY.ui.resume; behavior wiring is T11's job) ----------
  const resume = make('div', 'overlay resume');
  resume.id = 'resume';
  resume.hidden = true;
  resume.appendChild(make('div', 'resume-text', ui.resume));

  // --- fallback card (full-screen polite message) ------------------------------
  const fallback = make('div', 'overlay fallback');
  fallback.id = 'fallback';
  fallback.hidden = true;
  const fallbackCard = make('div', 'fallback-card');
  fallbackCard.appendChild(make('div', 'fallback-title', ui.title));
  fallbackCard.appendChild(make('div', 'fallback-message', ui.oldBrowser));
  fallback.appendChild(fallbackCard);

  // --- body selector (desktop right-edge rail / phone toggle panel) -----------
  // nav#selector holds one li > button.selector-row per SELECTOR_ORDER entry
  // (accent dot + display name); the phone-only #selector-toggle opens/closes
  // it via the panel-open class. Row clicks are wired once at build time to
  // the handler main.js registers through setBodySelectHandler.
  const selector = make('nav');
  selector.id = 'selector';
  selector.setAttribute('aria-label', ui.selectorAria);
  const selectorList = make('ul', 'selector-list');
  const rowByName = new Map();
  for (const name of SELECTOR_ORDER) {
    const item = make('li');
    const row = make('button', 'selector-row');
    row.type = 'button';
    row.dataset.body = name;
    const dot = make('span', 'selector-dot');
    dot.style.background = accentCss(BODIES[name].accentHex);
    row.appendChild(dot);
    row.appendChild(make('span', 'selector-name', BODIES[name].displayName));
    item.appendChild(row);
    selectorList.appendChild(item);
    rowByName.set(name, row);
    row.addEventListener('click', () => {
      selectHandler?.(name);
      closeSelectorPanel();
    });
  }
  selector.appendChild(selectorList);

  const selectorToggle = make('button', null, ui.selectorLabel);
  selectorToggle.id = 'selector-toggle';
  selectorToggle.type = 'button';
  selectorToggle.setAttribute('aria-expanded', 'false');
  selectorToggle.setAttribute('aria-controls', 'selector');
  // Opening never happens on desktop — the toggle is display:none there,
  // so this listener is only reachable inside the phone media query.
  selectorToggle.addEventListener('click', () => {
    const open = selector.classList.toggle('panel-open');
    selectorToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  root.append(loader, titleCard, infoCard, hint, credits, selector, selectorToggle, resume, fallback);

  // --- state -------------------------------------------------------------------
  let loaderDone = false;
  let hintFadeTimer = null;
  let selectHandler = null; // set by main.js via setBodySelectHandler
  let activeRow = null;     // the row currently carrying .active (null = none)

  /**
   * Close the phone panel if it is open. Returns true when it actually
   * closed (main.js lets an open panel consume the first Esc with this);
   * false on desktop — the matchMedia guard — or when nothing was open.
   */
  function closeSelectorPanel() {
    if (!matchMedia('(max-width: 700px)').matches) return false;
    if (!selector.classList.contains('panel-open')) return false;
    selector.classList.remove('panel-open');
    selectorToggle.setAttribute('aria-expanded', 'false');
    return true;
  }

  // --- API ---------------------------------------------------------------------
  return {
    /** Progress 0..1 → thin loader bar. Called from LoadingManager.onProgress. */
    setLoading(p) {
      const t = Math.max(0, Math.min(1, p));
      fill.style.width = `${(t * 100).toFixed(1)}%`;
    },

    /**
     * Fade the loader out, then set the `hidden` PROPERTY (test-pinned
     * semantics: `#loader.hidden === true`). main.js calls this on the first
     * rendered frame.
     */
    hideLoader() {
      if (loaderDone) return;
      loaderDone = true;
      loader.classList.add('done');
      setTimeout(() => { loader.hidden = true; }, LOADER_FADE_MS);
    },

    /** Tour title card: large name, epithet, blurb, stat chips. null → hide. */
    showTitleCard(cardData) {
      if (!cardData) {
        if (titleCard.classList.contains('visible')) titleCard.classList.remove('visible');
        return;
      }
      renderCard(titleCard, cardData, { withFunFact: false });
      titleCard.classList.add('visible');
    },

    hideTitleCard() {
      if (titleCard.classList.contains('visible')) {
        titleCard.classList.remove('visible');
      }
    },

    /** Info card for a focused body (content via buildCardData). */
    showInfoCard(name) {
      renderCard(infoCard, buildCardData(name), { withFunFact: true });
      infoCard.classList.add('visible');
    },

    hideInfoCard() {
      if (infoCard.classList.contains('visible')) {
        infoCard.classList.remove('visible');
      }
    },

    /** 'touch' | 'mouse' → pill wording; shows it and re-arms the ~6 s fade. */
    setHint(kind) {
      hint.textContent = kind === 'touch' ? ui.hintTouch : ui.hintText;
      hint.hidden = false;
      hint.classList.remove('faded');
      if (hintFadeTimer !== null) clearTimeout(hintFadeTimer);
      hintFadeTimer = setTimeout(() => hint.classList.add('faded'), HINT_FADE_MS);
    },

    /** body.idle hides the cursor (CSS: `body.idle { cursor: none }`). */
    setCursorIdle(idle) {
      document.body.classList.toggle('idle', idle === true);
    },

    showResume() { resume.hidden = false; },
    hideResume() { resume.hidden = true; },

    /** Full-screen old-browser card; main.js hides the loader around it. */
    showFallback() { fallback.hidden = false; },

    /**
     * Register the selector row-click handler: fn(name: string) — or null to
     * clear it (teardown does, so a stale director can never be clicked
     * during the re-boot gap). Row clicks always close the phone panel
     * after invoking the handler.
     */
    setBodySelectHandler(fn) { selectHandler = fn ?? null; },

    /**
     * Highlight the selector row for `name` (null clears every row). No DOM
     * writes when the requested row already holds the state — main.js gates
     * the call on focus changes, and this gate keeps it idempotent.
     */
    setActiveBody(name) {
      const row = name !== null ? (rowByName.get(name) ?? null) : null;
      if (row === activeRow) return;
      if (activeRow !== null) {
        activeRow.classList.remove('active');
        activeRow.removeAttribute('aria-current');
      }
      if (row !== null) {
        row.classList.add('active');
        row.setAttribute('aria-current', 'true');
      }
      activeRow = row;
    },

    closeSelectorPanel,
  };
}
