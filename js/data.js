/**
 * js/data.js — single source of truth for the exhibit.
 *
 * Pure data module: no three.js import, no DOM access, no side effects —
 * it is imported directly by `node --test` and by every rendering/UI task.
 *
 * All human-visible copy lives in COPY (bottom of this file) so the exhibit
 * can be reworded or translated without touching logic.
 */

// ---------------------------------------------------------------------------
// Global scale & simulation constants
// ---------------------------------------------------------------------------

export const SCALE = {
  timeScaleDaysPerSecond: 0.5, // 1 real second = 0.5 Earth days
  maxDtSeconds: 0.1,           // frame-delta clamp: the sim clock never jumps
  skyboxRadius: 2000,
  camera: { fov: 45, near: 0.1, far: 3000 },
  belt: { inner: 42, outer: 48 },
  flySeconds: 2,   // camera fly-to duration
  idleSeconds: 45, // idle timeout before the attract tour resumes
};

// ---------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------
// Radii/distances are the compressed scene-unit scale table; orbital periods
// and inclinations keep true relative values. phase0 values are distinct fixed
// radians (0.4–5.9) so no two planets line up at t=0. Rotation periods are
// artistically decoupled from orbital time — and from true physical day
// lengths — chosen for readable, varied spin, not exact spin ordering.
// Axial tilts are real;
// Venus is listed as 2.6° with `retrograde: true` (the 177.4° flip is carried
// by the retrograde flag, so the rendered spin reads correctly).

export const BODIES = {
  sun: {
    name: 'sun',
    displayName: 'Sun',
    kind: 'star',
    radius: 8,
    orbit: null,
    rotation: { periodSeconds: 60, tiltDeg: 0, retrograde: false },
    textures: { sun: true },
    atmosphere: null,
    accentHex: 0xffc46b,
  },
  mercury: {
    name: 'mercury',
    displayName: 'Mercury',
    kind: 'rocky',
    radius: 0.38,
    orbit: { distance: 16, periodDays: 87.97, inclinationDeg: 7, phase0: 0.4 },
    rotation: { periodSeconds: 15, tiltDeg: 0.03, retrograde: false },
    textures: { mercury: true },
    atmosphere: null,
    accentHex: 0xb5ada1,
  },
  venus: {
    name: 'venus',
    displayName: 'Venus',
    kind: 'rocky',
    radius: 0.95,
    orbit: { distance: 22, periodDays: 224.7, inclinationDeg: 3.4, phase0: 1.3 },
    rotation: { periodSeconds: 40, tiltDeg: 2.6, retrograde: true },
    textures: { venus: true },
    atmosphere: { colorHex: 0xe8d9b0, strength: 1.2 },
    accentHex: 0xe8c882,
  },
  earth: {
    name: 'earth',
    displayName: 'Earth',
    kind: 'earth',
    radius: 1.0,
    orbit: { distance: 28, periodDays: 365.25, inclinationDeg: 0, phase0: 2.2 },
    rotation: { periodSeconds: 24, tiltDeg: 23.4, retrograde: false },
    textures: {
      earth_daymap: true,
      earth_nightmap: true,
      earth_clouds: true,
      earth_normal: true,
      earth_specular: true,
    },
    atmosphere: { colorHex: 0x6fa8ff, strength: 1.0 },
    accentHex: 0x6fa8ff,
  },
  mars: {
    name: 'mars',
    displayName: 'Mars',
    kind: 'rocky',
    radius: 0.53,
    orbit: { distance: 36, periodDays: 687.0, inclinationDeg: 1.9, phase0: 3.1 },
    rotation: { periodSeconds: 23, tiltDeg: 25.2, retrograde: false },
    textures: { mars: true },
    atmosphere: { colorHex: 0xd99a6c, strength: 0.35 },
    accentHex: 0xd1603d,
  },
  jupiter: {
    name: 'jupiter',
    displayName: 'Jupiter',
    kind: 'gas',
    radius: 3.5,
    orbit: { distance: 58, periodDays: 4332.6, inclinationDeg: 1.3, phase0: 3.9 },
    rotation: { periodSeconds: 10, tiltDeg: 3.1, retrograde: false },
    textures: { jupiter: true },
    atmosphere: { colorHex: 0xd9c8a0, strength: 0.3 },
    accentHex: 0xd8b98a,
  },
  saturn: {
    name: 'saturn',
    displayName: 'Saturn',
    kind: 'gas',
    radius: 3.0,
    orbit: { distance: 76, periodDays: 10759, inclinationDeg: 2.5, phase0: 4.6 },
    rotation: { periodSeconds: 11, tiltDeg: 26.7, retrograde: false },
    textures: { saturn: true, ring_alpha: true },
    atmosphere: { colorHex: 0xe8dcae, strength: 0.25 },
    accentHex: 0xe4d3a1,
  },
  uranus: {
    name: 'uranus',
    displayName: 'Uranus',
    kind: 'gas',
    radius: 2.0,
    orbit: { distance: 92, periodDays: 30687, inclinationDeg: 0.8, phase0: 5.2 },
    rotation: { periodSeconds: 14, tiltDeg: 97.8, retrograde: false },
    textures: { uranus: true },
    atmosphere: { colorHex: 0x9ad4e8, strength: 0.5 },
    accentHex: 0x9ad4e8,
  },
  neptune: {
    name: 'neptune',
    displayName: 'Neptune',
    kind: 'gas',
    radius: 1.9,
    orbit: { distance: 106, periodDays: 60190, inclinationDeg: 1.8, phase0: 5.9 },
    rotation: { periodSeconds: 13, tiltDeg: 28.3, retrograde: false },
    textures: { neptune: true },
    atmosphere: { colorHex: 0x4a6fe8, strength: 0.6 },
    accentHex: 0x5a7fe0,
  },
  moon: {
    name: 'moon',
    displayName: 'Moon',
    kind: 'moon',
    radius: 0.27,
    orbit: { distance: 2.2, periodDays: 27.3, inclinationDeg: 5, phase0: 0.8 },
    rotation: { periodSeconds: 55, tiltDeg: 6.7, retrograde: false }, // tidally locked
    textures: { moon: true },
    atmosphere: null,
    accentHex: 0xc9c9cf,
    parent: 'earth',
  },
};

export const PLANET_ORDER = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];

// The body selector's fixed order: Sun first, then the planets, then the Moon.
export const SELECTOR_ORDER = ['sun', ...PLANET_ORDER, 'moon'];

// ---------------------------------------------------------------------------
// Texture manifest
// ---------------------------------------------------------------------------
// logicalName → shipped filenames, convention `<logical>_<res>.<ext>`.
// Resolutions follow the DESIGN.md asset manifest: heroes 4096 full / 2048
// mobile; small bodies 2048 in both sets; ring alpha strip as-is in both.

export const TEXTURE_FILES = {
  sun:            { full: 'sun_4096.jpg',            mobile: 'sun_2048.jpg' },
  mercury:        { full: 'mercury_2048.jpg',        mobile: 'mercury_2048.jpg' },
  venus:          { full: 'venus_4096.jpg',          mobile: 'venus_2048.jpg' },
  earth_daymap:   { full: 'earth_daymap_4096.jpg',   mobile: 'earth_daymap_2048.jpg' },
  earth_nightmap: { full: 'earth_nightmap_4096.jpg', mobile: 'earth_nightmap_2048.jpg' },
  earth_clouds:   { full: 'earth_clouds_4096.jpg',   mobile: 'earth_clouds_2048.jpg' },
  earth_normal:   { full: 'earth_normal_2048.jpg',   mobile: 'earth_normal_2048.jpg' },
  earth_specular: { full: 'earth_specular_2048.jpg', mobile: 'earth_specular_2048.jpg' },
  mars:           { full: 'mars_2048.jpg',           mobile: 'mars_2048.jpg' },
  jupiter:        { full: 'jupiter_4096.jpg',        mobile: 'jupiter_2048.jpg' },
  saturn:         { full: 'saturn_4096.jpg',         mobile: 'saturn_2048.jpg' },
  ring_alpha:     { full: 'ring_alpha_8192.png',     mobile: 'ring_alpha_8192.png' },
  uranus:         { full: 'uranus_2048.jpg',         mobile: 'uranus_2048.jpg' },
  neptune:        { full: 'neptune_2048.jpg',        mobile: 'neptune_2048.jpg' },
  moon:           { full: 'moon_2048.jpg',           mobile: 'moon_2048.jpg' },
  milkyway:       { full: 'milkyway_4096.jpg',       mobile: 'milkyway_2048.jpg' },
};

/** Resolve a texture's path for the chosen set: 'full' or 'mobile'. */
export function texturePath(logicalName, texSet) {
  // Object.hasOwn: prototype-chain names ('constructor', …) are unknown too.
  const entry = Object.hasOwn(TEXTURE_FILES, logicalName) ? TEXTURE_FILES[logicalName] : undefined;
  if (!entry) throw new Error(`Unknown texture logical name: ${logicalName}`);
  if (texSet === 'full') return `assets/textures/${entry.full}`;
  if (texSet === 'mobile') return `assets/textures-mobile/${entry.mobile}`;
  throw new Error(`Unknown texture set: ${texSet}`);
}

// ---------------------------------------------------------------------------
// Copy — every human-visible string in the exhibit
// ---------------------------------------------------------------------------

export const COPY = {
  ui: {
    title: 'Solar System',
    tagline: 'Eight planets, one star, endless sky',
    loader: 'Preparing the cosmos…',
    hintTouch: 'Touch to explore',
    hintText: 'Click any world to visit',
    resume: 'Resuming…',
    oldBrowser: 'This exhibit needs a newer browser to render in 3D. Please update your browser, or open it in a recent version of Chrome, Edge, Firefox, or Safari.',
    credits: 'Planetary and sky textures: Solar System Scope — solarsystemscope.com (CC BY 4.0). Earth normal/specular maps: three.js examples. Built with three.js (MIT).',
    selectorLabel: 'Explore',
    selectorAria: 'Visit a world',
  },

  // Moon counts verified against NASA/JPL (science.nasa.gov planet-moons
  // pages, Aug–Nov 2026 updates): Jupiter 115, Saturn 293, Uranus 29,
  // Neptune 16 — the 2026-12 expansion plan's pinned defaults predate the
  // 2025–2026 discovery batches.
  planets: {
    sun: {
      epithet: 'the star that anchors our world',
      blurb: 'A churning ball of plasma whose light makes every day on Earth possible.',
      stats: [
        ['Diameter', '1.39 million km'],
        ['Mass', '1.989 × 10³⁰ kg'],
        ['Surface gravity', '274 m/s²'],
        ['Rotation', '~25–35 days'],
        ['Temperature', '5,500 °C (surface)'],
        ['Core temperature', '~15 million °C'],
        ['Composition', '73% hydrogen, 25% helium'],
        ['Age', '4.6 billion years'],
      ],
      keyStats: [
        ['Diameter', '1.39 million km'],
        ['Mass', '1.989 × 10³⁰ kg'],
        ['Age', '4.6 billion years'],
      ],
      funFact: 'The Sun holds 99.86% of all the mass in the solar system.',
    },
    mercury: {
      epithet: 'the swift planet',
      blurb: 'A cratered, airless world that races around the Sun faster than any other planet.',
      stats: [
        ['Diameter', '4,879 km'],
        ['Mass (⊕ = 1)', '0.055'],
        ['Surface gravity', '3.7 m/s²'],
        ['Day length', '58.6 Earth days'],
        ['Year length', '88 Earth days'],
        ['Distance from Sun', '57.9 million km'],
        ['Temperature', '−173 to 427 °C'],
        ['Moons', '0'],
      ],
      keyStats: [
        ['Diameter', '4,879 km'],
        ['Mass (⊕ = 1)', '0.055'],
        ['Surface gravity', '3.7 m/s²'],
      ],
      funFact: 'A year on Mercury lasts just 88 days — but one solar day lasts two Mercurian years.',
    },
    venus: {
      epithet: "Earth's scorching twin",
      blurb: 'A cauldron beneath crushing acid clouds — the hottest planet in the solar system.',
      stats: [
        ['Diameter', '12,104 km'],
        ['Mass (⊕ = 1)', '0.815'],
        ['Surface gravity', '8.7 m/s²'],
        ['Day length', '243 Earth days'],
        ['Year length', '224.7 Earth days'],
        ['Distance from Sun', '108.2 million km'],
        ['Temperature', '464 °C'],
        ['Moons', '0'],
      ],
      keyStats: [
        ['Diameter', '12,104 km'],
        ['Mass (⊕ = 1)', '0.815'],
        ['Surface gravity', '8.7 m/s²'],
      ],
      funFact: 'Venus spins backwards — there, the Sun rises in the west and sets in the east.',
    },
    earth: {
      epithet: 'the Blue Marble',
      blurb: 'The only world we know of where oceans, life, and city lights share one thin blue shell.',
      stats: [
        ['Diameter', '12,742 km'],
        ['Mass (⊕ = 1)', '1'],
        ['Surface gravity', '9.8 m/s²'],
        ['Day length', '24.0 h'],
        ['Year length', '365.25 days'],
        ['Distance from Sun', '149.6 million km'],
        ['Temperature', '15 °C'],
        ['Moons', '1'],
      ],
      keyStats: [
        ['Diameter', '12,742 km'],
        ['Mass (⊕ = 1)', '1'],
        ['Surface gravity', '9.8 m/s²'],
      ],
      funFact: 'Earth is the only planet not named after a Greek or Roman god.',
    },
    mars: {
      epithet: 'the Red Planet',
      blurb: 'A rust-colored desert world with the tallest volcano and deepest canyon known.',
      stats: [
        ['Diameter', '6,779 km'],
        ['Mass (⊕ = 1)', '0.107'],
        ['Surface gravity', '3.7 m/s²'],
        ['Day length', '24.6 h'],
        ['Year length', '687 Earth days'],
        ['Distance from Sun', '227.9 million km'],
        ['Temperature', '−63 °C'],
        ['Moons', '2'],
      ],
      keyStats: [
        ['Diameter', '6,779 km'],
        ['Mass (⊕ = 1)', '0.107'],
        ['Surface gravity', '3.7 m/s²'],
      ],
      funFact: 'Olympus Mons rises about 22 km — two and a half times the height of Mount Everest.',
    },
    jupiter: {
      epithet: 'king of the planets',
      blurb: 'A giant of bands and vortices, where the Great Red Spot has raged for centuries.',
      stats: [
        ['Diameter', '139,820 km'],
        ['Mass (⊕ = 1)', '318'],
        ['Surface gravity', '24.8 m/s²'],
        ['Day length', '9.9 h'],
        ['Year length', '11.9 Earth years'],
        ['Distance from Sun', '778.5 million km'],
        ['Temperature', '−110 °C'],
        ['Moons', '115'],
      ],
      keyStats: [
        ['Diameter', '139,820 km'],
        ['Mass (⊕ = 1)', '318'],
        ['Surface gravity', '24.8 m/s²'],
      ],
      funFact: 'Every other planet combined could fit inside Jupiter.',
    },
    saturn: {
      epithet: 'the ringed jewel',
      blurb: 'Encircled by billions of sparkling shards of ice and rock, the solar system\'s most elegant world.',
      stats: [
        ['Diameter', '116,460 km'],
        ['Mass (⊕ = 1)', '95'],
        ['Surface gravity', '10.4 m/s²'],
        ['Day length', '10.7 h'],
        ['Year length', '29.4 Earth years'],
        ['Distance from Sun', '1.43 billion km'],
        ['Temperature', '−140 °C'],
        ['Moons', '293'],
      ],
      keyStats: [
        ['Diameter', '116,460 km'],
        ['Mass (⊕ = 1)', '95'],
        ['Surface gravity', '10.4 m/s²'],
      ],
      funFact: 'Saturn is so light it would float in a (very large) bath of water.',
    },
    uranus: {
      epithet: 'the sideways planet',
      blurb: 'An ice giant tipped on its side, rolling around the Sun like a ball.',
      stats: [
        ['Diameter', '50,724 km'],
        ['Mass (⊕ = 1)', '14.5'],
        ['Surface gravity', '8.7 m/s²'],
        ['Day length', '17.2 h'],
        ['Year length', '84 Earth years'],
        ['Distance from Sun', '2.87 billion km'],
        ['Temperature', '−195 °C'],
        ['Moons', '29'],
      ],
      keyStats: [
        ['Diameter', '50,724 km'],
        ['Mass (⊕ = 1)', '14.5'],
        ['Surface gravity', '8.7 m/s²'],
      ],
      funFact: 'One pole points at the Sun for 42 years, then waits in darkness for another 42.',
    },
    neptune: {
      epithet: 'the windswept farthest world',
      blurb: 'Deep blue and storm-lashed, where supersonic winds scour the fastest air in the solar system.',
      stats: [
        ['Diameter', '49,244 km'],
        ['Mass (⊕ = 1)', '17'],
        ['Surface gravity', '11.2 m/s²'],
        ['Day length', '16.1 h'],
        ['Year length', '164.8 Earth years'],
        ['Distance from Sun', '4.5 billion km'],
        ['Temperature', '−200 °C'],
        ['Moons', '16'],
      ],
      keyStats: [
        ['Diameter', '49,244 km'],
        ['Mass (⊕ = 1)', '17'],
        ['Surface gravity', '11.2 m/s²'],
      ],
      funFact: "Neptune's winds reach 2,000 km/h — the fastest measured on any planet.",
    },
    moon: {
      epithet: "Earth's constant companion",
      blurb: 'Tidally locked and steadily drifting, the Moon steers our tides and steadies our spin.',
      stats: [
        ['Diameter', '3,474 km'],
        ['Mass (⊕ = 1)', '0.0123'],
        ['Surface gravity', '1.62 m/s²'],
        ['Day length', '29.5 Earth days'],
        ['Orbital period', '27.3 days'],
        ['Distance from Earth', '384,400 km'],
        ['Temperature', '−173 to 127 °C'],
        ['Orbital speed', '1.02 km/s'],
      ],
      keyStats: [
        ['Diameter', '3,474 km'],
        ['Distance from Earth', '384,400 km'],
        ['Orbital period', '27.3 days'],
      ],
      funFact: 'The Moon drifts about 3.8 cm farther from Earth each year.',
    },
  },
};

// ---------------------------------------------------------------------------
// Card data (tour title cards + tap cards)
// ---------------------------------------------------------------------------

/** Assemble the info-card payload for a body; throws on unknown name. */
export function buildCardData(name) {
  // Object.hasOwn: prototype-chain names ('constructor', …) are unknown too.
  const body = Object.hasOwn(BODIES, name) ? BODIES[name] : undefined;
  const copy = Object.hasOwn(COPY.planets, name) ? COPY.planets[name] : undefined;
  if (!body || !copy) throw new Error(`Unknown body for card data: ${name}`);
  return {
    displayName: body.displayName,
    epithet: copy.epithet,
    blurb: copy.blurb,
    stats: copy.stats,
    keyStats: copy.keyStats,
    funFact: copy.funFact,
    accentHex: body.accentHex,
  };
}
