import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOverrides, detectProfile, applyOverrides, createWatchdog } from '../js/quality.js';

test('detectProfile table', () => {
  assert.deepEqual(detectProfile({ coarsePointer: false, innerWidth: 1920 }), { texSet: 'full', tier: 'high' });
  assert.deepEqual(detectProfile({ coarsePointer: true, innerWidth: 390 }), { texSet: 'mobile', tier: 'medium' });
  assert.deepEqual(detectProfile({ innerWidth: 1024, deviceMemory: 4 }), { texSet: 'mobile', tier: 'medium' });
  assert.deepEqual(detectProfile({ innerWidth: 1440, hardwareConcurrency: 8 }), { texSet: 'full', tier: 'high' });
  assert.deepEqual(detectProfile({ coarsePointer: true, innerWidth: 800, deviceMemory: 8, hardwareConcurrency: 8 }), { texSet: 'mobile', tier: 'medium' });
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
