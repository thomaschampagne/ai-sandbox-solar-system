import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { TEXTURE_FILES, texturePath } from '../js/data.js';

const VERBATIM = ['ring_alpha', 'earth_normal', 'earth_specular'];
const FULL_DIMS = {
  sun: [4096, 2048], earth_daymap: [4096, 2048], earth_nightmap: [4096, 2048],
  earth_clouds: [4096, 2048], jupiter: [4096, 2048], saturn: [4096, 2048],
  venus: [4096, 2048], milkyway: [4096, 2048],
  mercury: [2048, 1024], mars: [2048, 1024], uranus: [2048, 1024],
  neptune: [2048, 1024], moon: [2048, 1024],
  ring_alpha: [8192, 500], earth_normal: [2048, 1024], earth_specular: [2048, 1024],
};
const MOBILE_DIMS = Object.fromEntries(Object.entries(FULL_DIMS).map(([k, v]) =>
  [k, VERBATIM.includes(k) ? v : [2048, 1024]]));

async function checkSet(setName, dims) {
  for (const [logical, exp] of Object.entries(dims)) {
    assert.ok(TEXTURE_FILES[logical], `manifest missing ${logical}`);
    const p = texturePath(logical, setName);
    assert.ok(fs.existsSync(p), `missing ${p}`);
    const m = await sharp(p).metadata();
    assert.equal(`${m.width}x${m.height}`, exp.join('x'), `${setName}/${logical}`);
  }
}

test('full set: all files exist at policy dimensions', () => checkSet('full', FULL_DIMS));
test('mobile set: all files exist at policy dimensions', () => checkSet('mobile', MOBILE_DIMS));
test('total asset size within budget', () => {
  let total = 0;
  for (const dir of ['assets/textures', 'assets/textures-mobile'])
    for (const f of fs.readdirSync(dir)) total += fs.statSync(`${dir}/${f}`).size;
  assert.ok(total <= 40 * 1024 * 1024, `${(total / 1e6).toFixed(1)} MB`);
});
