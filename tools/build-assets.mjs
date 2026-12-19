// Asset pipeline: builds the two bundled texture sets (full + mobile).
// CLI: npm run build:assets  →  node tools/build-assets.mjs
// Downloads sources into tools/cache/ (gitignored; cached files are reused),
// downscales/copies with sharp into the exact texturePath() locations, then
// re-verifies every output's dimensions and prints per-set MB totals.
// Exits non-zero if any download fails or any output is missing/mis-sized.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { TEXTURE_FILES, texturePath } from '../js/data.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE_DIR = path.join(ROOT, 'tools', 'cache');

const SSS = 'https://www.solarsystemscope.com/textures/download/';
const THREEJS = 'https://threejs.org/examples/textures/planets/';

// logicalName → source URL; the cache file is the URL's basename.
const SOURCES = {
  sun: `${SSS}8k_sun.jpg`,
  mercury: `${SSS}8k_mercury.jpg`,
  venus: `${SSS}4k_venus_atmosphere.jpg`,
  earth_daymap: `${SSS}8k_earth_daymap.jpg`,
  earth_nightmap: `${SSS}8k_earth_nightmap.jpg`,
  earth_clouds: `${SSS}8k_earth_clouds.jpg`,
  mars: `${SSS}8k_mars.jpg`,
  jupiter: `${SSS}8k_jupiter.jpg`,
  saturn: `${SSS}8k_saturn.jpg`,
  ring_alpha: `${SSS}8k_saturn_ring_alpha.png`,
  // The brief's 8k_uranus/8k_neptune URLs 404 — the catalog (checked
  // 2026-12-19) offers only 2k versions for these two, natively 2048×1024,
  // which is exactly the small-body target size.
  uranus: `${SSS}2k_uranus.jpg`,
  neptune: `${SSS}2k_neptune.jpg`,
  moon: `${SSS}8k_moon.jpg`,
  milkyway: `${SSS}8k_stars_milky_way.jpg`,
  earth_normal: `${THREEJS}earth_normal_2048.jpg`,
  earth_specular: `${THREEJS}earth_specular_2048.jpg`,
};

// Copied verbatim to both sets (never re-encoded).
const VERBATIM = ['ring_alpha', 'earth_normal', 'earth_specular'];
// Full-set policy: heroes → 4096×2048; small bodies → 2048×1024.
// Mobile set: everything except ring_alpha → 2048×1024.
const HEROES = ['sun', 'earth_daymap', 'earth_nightmap', 'earth_clouds',
  'jupiter', 'saturn', 'venus', 'milkyway'];
const SMALL = ['mercury', 'mars', 'uranus', 'neptune', 'moon'];
// The sun/jupiter sources are natively 4096×2048, so the full set is a
// plain copy of the cache file — no re-encode.
const FULL_NATIVE_COPY = new Set(['sun', 'jupiter']);

const FULL_DIMS = {
  ...Object.fromEntries(HEROES.map((k) => [k, [4096, 2048]])),
  ...Object.fromEntries(SMALL.map((k) => [k, [2048, 1024]])),
  ring_alpha: [8192, 500],
  // Measured 2026-12-19: both three.js example maps are 2048×1024 JPEGs.
  earth_normal: [2048, 1024],
  earth_specular: [2048, 1024],
};
const MOBILE_DIMS = Object.fromEntries(Object.entries(FULL_DIMS).map(([k, v]) =>
  [k, VERBATIM.includes(k) ? v : [2048, 1024]]));
const DIMS = { full: FULL_DIMS, mobile: MOBILE_DIMS };
const SETS = ['full', 'mobile'];

// Guard: js/data.js is the single source of truth — every manifest entry
// must have a source URL and policy dimensions for both sets.
for (const logical of Object.keys(TEXTURE_FILES)) {
  if (!SOURCES[logical]) throw new Error(`No source URL for ${logical}`);
  for (const set of SETS)
    if (!DIMS[set][logical]) throw new Error(`No dimensions for ${set}/${logical}`);
}

/** Fetch a URL into the cache (atomic: .part file, then rename). */
async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status} ${res.statusText}`);
  const tmp = `${dest}.part`;
  await fs.promises.writeFile(tmp, Buffer.from(await res.arrayBuffer()));
  await fs.promises.rename(tmp, dest);
}

/** Cached source path for a logical name; downloads it on a cache miss. */
async function ensureSource(logical) {
  const url = SOURCES[logical];
  const dest = path.join(CACHE_DIR, url.slice(url.lastIndexOf('/') + 1));
  if (!fs.existsSync(dest) || fs.statSync(dest).size === 0) {
    console.log(`download ${url}`);
    await download(url, dest);
  }
  return dest;
}

/** Write one texture: verbatim/native copies stay raw, everything else
 *  goes through sharp (resize + JPEG q82). PNGs are only ever copied. */
async function buildOne(logical, set) {
  const src = await ensureSource(logical);
  const out = path.join(ROOT, texturePath(logical, set));
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  if (VERBATIM.includes(logical) || (set === 'full' && FULL_NATIVE_COPY.has(logical))) {
    await fs.promises.copyFile(src, out);
  } else {
    const [w, h] = DIMS[set][logical];
    await sharp(src).resize(w, h).jpeg({ quality: 82 }).toFile(out);
  }
}

/** Re-verify every output exists at its policy dimensions; exit 1 on any
 *  mismatch (after printing every problem found). */
async function verify() {
  const problems = [];
  for (const set of SETS) {
    for (const [logical, [w, h]] of Object.entries(DIMS[set])) {
      const rel = texturePath(logical, set);
      const p = path.join(ROOT, rel);
      if (!fs.existsSync(p)) { problems.push(`missing ${rel}`); continue; }
      const m = await sharp(p).metadata();
      if (m.width !== w || m.height !== h)
        problems.push(`${rel}: ${m.width}x${m.height} ≠ ${w}x${h}`);
    }
  }
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
}

/** Per-set byte total over the shipped directory. */
function setBytes(set) {
  const dir = path.join(ROOT, set === 'full' ? 'assets/textures' : 'assets/textures-mobile');
  let total = 0;
  for (const f of fs.readdirSync(dir)) total += fs.statSync(path.join(dir, f)).size;
  return total;
}

async function main() {
  await fs.promises.mkdir(CACHE_DIR, { recursive: true });
  for (const logical of Object.keys(TEXTURE_FILES))
    for (const set of SETS)
      await buildOne(logical, set);
  await verify();
  for (const set of SETS)
    console.log(`${set} set: ${(setBytes(set) / 1e6).toFixed(1)} MB`);
}

main().catch((err) => { console.error(err); process.exit(1); });
