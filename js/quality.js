/**
 * js/quality.js — device profile, query-string overrides, FPS watchdog.
 *
 * Purity contract: no three.js import, no DOM access (not even at the top
 * level), no side effects — plain `node --test` imports this module directly.
 * The bootstrap collects the environment itself (matchMedia coarse-pointer
 * flag, innerWidth, navigator.deviceMemory, hardwareConcurrency,
 * location.search) and hands the values in; nothing here reads them itself.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Quality ladder, best → worst. The watchdog steps along this array. */
const TIERS = ['high', 'medium', 'low'];

/**
 * Width (CSS px) below which the mobile texture set is chosen.
 * NOTE: the task brief's prose says 900 here, but its verbatim test table
 * requires innerWidth 800 → 'full' (task-5-brief.md, test line 28), i.e. a
 * cutoff ≤ 800; 768 (the tier-width threshold, matching DESIGN.md) is the
 * closest brief-consistent value. See task-5-report.md — reconcile the brief
 * and this constant together before changing either.
 */
const MOBILE_TEXSET_WIDTH = 768;

/** Device heuristics for starting at the medium tier (DESIGN.md). */
const MEDIUM_TIER_WIDTH = 768; // viewport < 768 px
const MEDIUM_TIER_MEMORY_GB = 4; // navigator.deviceMemory <= 4
const MEDIUM_TIER_CORES = 4; // hardwareConcurrency <= 4

/** Watchdog hysteresis (DESIGN.md "Performance & robustness"). */
const LOW_FPS = 45; // below this, a sample counts toward a downgrade streak
const HIGH_FPS = 58; // above this, a sample accumulates upgrade seconds
const DOWNGRADE_STREAK = 3; // consecutive low-fps samples → step down one tier
const UPGRADE_SECONDS = 10; // accumulated high-fps seconds → step up one tier

// ---------------------------------------------------------------------------
// Device profile
// ---------------------------------------------------------------------------

/**
 * Initial quality decision from device hints. Every field of `env` may be
 * undefined (desktop browsers lack deviceMemory; callers may lack data) —
 * undefined numerics never trigger their rule.
 *
 * @param {{coarsePointer?: boolean, innerWidth?: number, deviceMemory?: number,
 *          hardwareConcurrency?: number}} env
 * @returns {{texSet: 'full'|'mobile', tier: 'high'|'medium'}}
 */
export function detectProfile(env = {}) {
  const { coarsePointer, innerWidth, deviceMemory, hardwareConcurrency } = env;
  const texSet =
    innerWidth !== undefined && innerWidth < MOBILE_TEXSET_WIDTH ? 'mobile' : 'full';
  const weakDevice =
    Boolean(coarsePointer) ||
    (innerWidth !== undefined && innerWidth < MEDIUM_TIER_WIDTH) ||
    (deviceMemory !== undefined && deviceMemory <= MEDIUM_TIER_MEMORY_GB) ||
    (hardwareConcurrency !== undefined && hardwareConcurrency <= MEDIUM_TIER_CORES);
  return { texSet, tier: weakDevice ? 'medium' : 'high' };
}

// ---------------------------------------------------------------------------
// Query-string overrides
// ---------------------------------------------------------------------------

/**
 * Parse `?tex=`, `?quality=`, `?idle=`, `?texfail=`, `?fallback=` from a
 * URLSearchParams-like object (anything with `.get`; never touches
 * location/window here). Invalid or absent values omit their key entirely.
 *
 * `quality=med` is normalised to the tier name `medium`, so the returned
 * `tier` is always a real tier ('high' | 'medium' | 'low').
 *
 * @param {{get(name: string): string|null}} search
 * @returns {{texSet?: 'full'|'mobile', tier?: string, idleSeconds?: number,
 *            texfail?: string, fallback?: boolean}}
 */
export function parseOverrides(search) {
  const out = {};

  const tex = search.get('tex');
  if (tex === 'full' || tex === 'mobile') out.texSet = tex;

  const quality = search.get('quality');
  if (quality === 'high' || quality === 'med' || quality === 'low') {
    out.tier = quality === 'med' ? 'medium' : quality;
  }

  // Absent → Number(null) === 0 → rejected by the > 0 check; 'abc' → NaN.
  const idle = Number(search.get('idle'));
  if (Number.isFinite(idle) && idle > 0) out.idleSeconds = idle;

  const texfail = search.get('texfail');
  if (texfail) out.texfail = texfail; // non-empty string only

  if (search.get('fallback') === '1') out.fallback = true;

  return out;
}

/**
 * Merge parsed overrides over a detected profile — overrides win. The merged
 * object is what the rest of the app consumes.
 *
 * @param {{texSet: string, tier: string}} profile
 * @param {{texSet?: string, tier?: string}} overrides
 * @returns {{texSet: string, tier: string}}
 */
export function applyOverrides(profile, overrides) {
  const merged = { texSet: profile.texSet, tier: profile.tier };
  if (overrides.texSet !== undefined) merged.texSet = overrides.texSet;
  if (overrides.tier !== undefined) merged.tier = overrides.tier;
  return merged;
}

// ---------------------------------------------------------------------------
// FPS watchdog
// ---------------------------------------------------------------------------

/**
 * Runtime quality governor with hysteresis.
 *
 * - 3 consecutive samples below 45 fps → step one tier down (high→medium→low).
 * - 10 accumulated seconds of samples above 58 fps → step one tier up.
 * - 45 ≤ fps ≤ 58 is the dead zone: it resets both counters, so borderline
 *   performance never churns the tier.
 * - Steps clamp at the ends of the ladder; `onTier(newTier, oldTier)` fires
 *   only when the tier actually changes.
 *
 * @param {{onTier?: (newTier: string, oldTier: string) => void}} opts
 * @returns {{tier: string, sample(fps: number, dtSeconds: number): void,
 *            forceTier(t: string): void}}
 */
export function createWatchdog({ onTier } = {}) {
  let tier = TIERS[0]; // start at the top; boot heuristics may force lower
  let lowStreak = 0;
  let highAccum = 0;

  function stepTo(next) {
    const prev = tier;
    if (next === prev) return;
    tier = next;
    if (onTier) onTier(next, prev);
  }

  return {
    get tier() {
      return tier;
    },

    /**
     * Feed one frame's measurement. `dtSeconds` is the frame delta used to
     * accumulate the high-fps budget (clamping is the caller's job).
     */
    sample(fps, dtSeconds) {
      lowStreak = fps < LOW_FPS ? lowStreak + 1 : 0;
      highAccum = fps > HIGH_FPS ? highAccum + dtSeconds : 0;

      const i = TIERS.indexOf(tier);
      if (lowStreak >= DOWNGRADE_STREAK && i < TIERS.length - 1) {
        lowStreak = 0;
        stepTo(TIERS[i + 1]); // toward 'low'
      } else if (highAccum >= UPGRADE_SECONDS && i > 0) {
        highAccum = 0;
        stepTo(TIERS[i - 1]); // toward 'high'
      }
    },

    /** Set the tier silently (boot-time overrides); onTier does not fire. */
    forceTier(t) {
      tier = t;
    },
  };
}
