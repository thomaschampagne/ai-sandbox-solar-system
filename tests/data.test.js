import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SCALE, BODIES, PLANET_ORDER, SELECTOR_ORDER, TEXTURE_FILES, texturePath, buildCardData, COPY } from '../js/data.js';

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

test('sun pick-sphere stays inside the inner system (guard)', () => {
  const src = fs.readFileSync(new URL('../js/planets.js', import.meta.url), 'utf8');
  assert.match(src, /SUN_HIT_RADIUS = 10\b/);
  // The screen-space negative tap (empty space near the Sun releases focus) is
  // deliberately not tested — perspective makes it ambiguous. This guard pins
  // the ruling instead: the pick sphere covers the visible disc with touch
  // margin but stays strictly inside Mercury's orbit.
  assert.ok(BODIES.sun.radius <= 10 && 10 < BODIES.mercury.orbit.distance,
    `sun.radius = ${BODIES.sun.radius}, mercury orbit = ${BODIES.mercury.orbit.distance}`);
});

test('texturePath resolves both sets', () => {
  assert.equal(texturePath('earth_daymap', 'full'), 'assets/textures/earth_daymap_4096.jpg');
  assert.equal(texturePath('earth_daymap', 'mobile'), 'assets/textures-mobile/earth_daymap_2048.jpg');
  assert.equal(texturePath('ring_alpha', 'full'), 'assets/textures/ring_alpha_8192.png');
  for (const [k, v] of Object.entries(TEXTURE_FILES)) assert.ok(v.full && v.mobile, k);
});

test('every BODIES texture key resolves in TEXTURE_FILES (16-name vocabulary)', () => {
  for (const b of Object.values(BODIES))
    for (const k of Object.keys(b.textures))
      assert.ok(Object.hasOwn(TEXTURE_FILES, k), `${b.name}: "${k}" not in manifest`);
  assert.equal(Object.keys(TEXTURE_FILES).length, 16); // binding vocabulary: 15 body textures + milkyway
});

test('card data complete for all ten bodies', () => {
  for (const n of ['sun', ...PLANET_ORDER, 'moon']) {
    const c = buildCardData(n);
    assert.ok(c.displayName && c.epithet && c.blurb && c.funFact, n);
    assert.ok(c.stats.length >= 8, `${n}: stats.length = ${c.stats.length}`);
    const labels = new Set(c.stats.map(([label]) => label));
    assert.equal(labels.size, c.stats.length, `${n}: duplicate stat labels`);
    assert.ok(c.keyStats.length >= 2 && c.keyStats.length <= 3,
      `${n}: keyStats.length = ${c.keyStats.length}`);
    assert.equal(c.keyStats[0][0], 'Diameter', `${n}: first keyStats label`);
    for (const [label, value] of c.keyStats) {
      assert.ok(c.stats.some(([l, v]) => l === label && v === value),
        `${n}: keyStats pair [${label}, ${value}] missing from stats`);
    }
  }
  // tour cards and tap cards also address the Sun and Moon:
  assert.ok(buildCardData('sun').epithet);
  assert.ok(buildCardData('moon').blurb);
  assert.throws(() => buildCardData('pluto'));
});

test('hint copy covers every world', () => {
  assert.equal(COPY.ui.hintText, 'Click any world to visit');
});

test('copy ui strings exist', () => {
  for (const k of ['title', 'loader', 'hintTouch', 'hintText', 'credits', 'oldBrowser', 'resume', 'selectorLabel', 'selectorAria']) assert.ok(COPY.ui[k], k);
});

test('selector order covers every body once', () => {
  assert.deepEqual(SELECTOR_ORDER,
    ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'moon']);
  assert.equal(SELECTOR_ORDER.length, 10);
  for (const name of SELECTOR_ORDER) assert.ok(Object.hasOwn(BODIES, name), name);
});
