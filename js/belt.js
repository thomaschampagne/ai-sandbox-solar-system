/**
 * js/belt.js — the asteroid belt: instanced noise-displaced icosahedron
 * rocks (≤ 4 geometry variants) placed by sim.js's deterministic
 * beltPlacement, in a dark grey rough material, drifting slowly at
 * variant-desynchronized speeds so the mass never reads as one rigid ring.
 *
 * Browser-only module; top level is DOM-free.
 */

import * as THREE from 'three';
import { beltPlacement } from './sim.js';

/** Belt instance counts per quality tier (controller-pinned). */
export const BELT_COUNTS = { high: 3000, medium: 2000, low: 1200 };

const VARIANT_COUNT = 4;      // ≤ 4 geometry variants (task brief)
const BASE_OMEGA = 0.002;     // rad/s — the whole belt circles very slowly
const VARIANT_OMEGA_SCALES = [1.0, 0.93, 1.07, 0.97]; // variants shear against each other
const VARIANT_SQUASHES = [0.82, 1.14, 0.9, 1.05];     // per-variant axis stretch
const ROCK_COLOR = 0x4c4a47;  // dark grey
const ROCK_ROUGHNESS = 0.95;

/** Tier → instance count, falling back to 'high' for unknown tiers. */
export function beltCountFor(tier) {
  return BELT_COUNTS[tier] !== undefined ? BELT_COUNTS[tier] : BELT_COUNTS.high;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Deterministic per-vertex hash → [0, 1). Quantizes the position so the
 * icosahedron's duplicated (non-indexed) vertices displace identically —
 * no cracks between faces.
 */
function rockNoise(x, y, z, seed) {
  let n = Math.imul(Math.round(x * 89), 0x27d4eb2d)
    ^ Math.imul(Math.round(y * 89), 0x165667b1)
    ^ Math.imul(Math.round(z * 89), 0xcd9e5e3b)
    ^ seed;
  n = Math.imul(n ^ (n >>> 15), 0x2545f491);
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
}

/** One irregular rock variant: icosahedron with seeded radial noise displacement. */
function makeRockGeometry(seed, squash) {
  const geometry = new THREE.IcosahedronGeometry(1, 1); // non-indexed → flat facets
  const position = geometry.attributes.position;
  const scratch = new THREE.Vector3(); // build-time only
  for (let i = 0; i < position.count; i += 1) {
    scratch.fromBufferAttribute(position, i);
    scratch.multiplyScalar(0.7 + 0.6 * rockNoise(scratch.x, scratch.y, scratch.z, seed));
    position.setXYZ(i, scratch.x, scratch.y, scratch.z);
  }
  geometry.scale(1, squash, 1);
  geometry.computeVertexNormals(); // flat-shaded chunks
  return geometry;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {{count: number, seed?: number}} opts — count comes from the tier
 *   via beltCountFor(); seed defaults to 1234 (beltPlacement contract).
 * @returns {{mesh: THREE.Group, update(dtSeconds: number): void}}
 *   `mesh` is the single Group node holding the ≤ 4 InstancedMesh variants
 *   (the interface's one-node handle for main.js).
 */
export function createBelt({ count, seed = 1234 }) {
  const items = beltPlacement(count, seed);
  const material = new THREE.MeshStandardMaterial({
    color: ROCK_COLOR,
    roughness: ROCK_ROUGHNESS,
    metalness: 0.05,
  });

  // Round-robin assignment: item k → variant k % VARIANT_COUNT.
  const perVariant = new Array(VARIANT_COUNT).fill(0);
  for (let k = 0; k < items.length; k += 1) perVariant[k % VARIANT_COUNT] += 1;

  const group = new THREE.Group();
  group.name = 'asteroid-belt';

  const variants = [];
  const matrix = new THREE.Matrix4();     // build-time scratch
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (let v = 0; v < VARIANT_COUNT; v += 1) {
    const geometry = makeRockGeometry(seed + v * 7919, VARIANT_SQUASHES[v]);
    const mesh = new THREE.InstancedMesh(geometry, material, perVariant[v]);
    mesh.name = `belt-variant-${v}`;
    mesh.frustumCulled = false; // the belt surrounds the origin; unit-sphere bounds would cull wrongly

    let slot = 0;
    for (let k = v; k < items.length; k += VARIANT_COUNT) {
      const item = items[k];
      // One placement rotation drives a deterministic tumble per rock.
      euler.set(item.rot, item.rot * 2.399963, item.rot * 0.7);
      quaternion.setFromEuler(euler);
      position.set(Math.cos(item.angle) * item.radius, item.y, Math.sin(item.angle) * item.radius);
      scale.setScalar(item.scale);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(slot, matrix);
      slot += 1;
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    variants.push(mesh);
  }

  function update(dtSeconds) {
    group.rotation.y += BASE_OMEGA * dtSeconds;
    // Variant-desynchronized drift: the groups shear slowly against each
    // other, so the belt never reads as one rigid ring.
    for (let v = 0; v < variants.length; v += 1) {
      variants[v].rotation.y += BASE_OMEGA * (VARIANT_OMEGA_SCALES[v] - 1) * dtSeconds;
    }
  }

  return { mesh: group, update };
}
