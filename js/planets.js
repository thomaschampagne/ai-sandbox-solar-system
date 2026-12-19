/**
 * js/planets.js — the 8 planets + the Moon: surface ShaderMaterials with a
 * soft day/night terminator, Earth's full extras stack (city lights, cloud
 * shell, ocean specular, normal-map relief), atmosphere rim shells, the
 * asteroid-belt-adjacent Saturn rings (via rings.js), invisible hit spheres
 * for T11's raycasting, and deterministic procedural fallbacks for every
 * texture load (warn once, never error).
 *
 * Browser-only module; top level is DOM-free. GLSL lives in template
 * strings; every three.js object is created inside createBodies().
 */

import * as THREE from 'three';
import { BODIES } from './data.js';
import { orbitPosition } from './sim.js';
import { loadTexture } from './scene.js';
import { createRings } from './rings.js';

const TAU = Math.PI * 2;

// Node structure per body (task brief): the OUTER node carries the orbit
// position and the axial tilt; the INNER node carries the spin. Shells
// (clouds, atmosphere, rings, hit sphere) hang off the outer node so they
// inherit tilt + position without the surface spin.
const CLOUD_SCALE = 1.01;        // cloud shell radius multiplier
const CLOUD_SPIN_FACTOR = 1.15;  // clouds drift at ×1.15 the surface rate
const ATMO_SCALE = 1.045;        // atmosphere rim shell radius multiplier
const HIT_RADIUS_FACTOR = 2.2;   // hit sphere radius = max(radius × 2.2, 0.9)
const HIT_RADIUS_MIN = 0.9;
const SUN_HIT_RADIUS = 10; // ruling 2026-12-19: visible disc 8 + touch margin, capped below Mercury's orbit (16)

// The Sun sits at the world origin for the whole exhibit (sun.js's group,
// the point light); shaders take it as a shared uniform instead of
// hardcoding the assumption inline.
const SUN_POSITION = new THREE.Vector3(0, 0, 0);

// Maps that are NOT color data — their fallbacks stay linear (mirrors
// scene.js's LINEAR_LOGICAL_NAMES; the module boundary keeps planets.js
// self-contained).
const LINEAR_FALLBACK_NAMES = new Set(['ring_alpha', 'earth_specular', 'earth_normal']);

// ---------------------------------------------------------------------------
// GLSL — template strings only, per task brief
// ---------------------------------------------------------------------------

const BODY_VERTEX_SHADER = `
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  vUv = uv;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const SURFACE_FRAGMENT_SHADER = `
uniform sampler2D uMap;
uniform vec3 uSunPos;
#ifdef EARTH_EXTRAS
uniform sampler2D uNightMap;
uniform sampler2D uSpecularMap;
uniform sampler2D uNormalMap;
#endif
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  vec3 normal = normalize(vWorldNormal);
#ifdef EARTH_EXTRAS
  // Normal-map relief via derivative TBN — equirect UVs carry no tangent
  // attribute, so screen-space derivatives build the basis per fragment.
  // The inversesqrt guard keeps the poles (degenerate UV Jacobian) NaN-free.
  vec3 dpdx = dFdx(vWorldPosition);
  vec3 dpdy = dFdy(vWorldPosition);
  vec2 duvdx = dFdx(vUv);
  vec2 duvdy = dFdy(vUv);
  vec3 rawTangent = dpdx * duvdy.y - dpdy * duvdx.y;
  vec3 tangent = rawTangent * inversesqrt(max(dot(rawTangent, rawTangent), 1e-12));
  vec3 bitangent = cross(normal, tangent);
  vec3 mapNormal = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
  normal = normalize(tangent * mapNormal.x + bitangent * mapNormal.y + normal * mapNormal.z);
#endif
  vec3 toSun = normalize(uSunPos - vWorldPosition);
  float sunDot = dot(normal, toSun);
  // Soft day/night terminator: a smooth scattering blend across the
  // boundary instead of a hard cos clamp.
  float day = smoothstep(-0.18, 0.32, sunDot);

  // Faint ambient floor so the night side is not pure black.
  vec3 color = texture2D(uMap, vUv).rgb * (day + 0.035);

#ifdef EARTH_EXTRAS
  // City lights: emissive night map, masked to the night side.
  vec3 night = texture2D(uNightMap, vUv).rgb;
  color += night * (1.0 - day) * 1.35;

  // Ocean specular: sun-aligned Blinn highlight, masked to water (the
  // specular map's white) and to the day side.
  vec3 viewDir = normalize(cameraPosition - vWorldPosition);
  vec3 halfDir = normalize(toSun + viewDir);
  float water = texture2D(uSpecularMap, vUv).r;
  float spec = pow(max(dot(normal, halfDir), 0.0), 42.0) * water * day;
  color += vec3(1.0, 0.96, 0.88) * spec * 0.9;
#endif

  gl_FragColor = vec4(color, 1.0);
}
`;

const CLOUD_FRAGMENT_SHADER = `
uniform sampler2D uClouds;
uniform vec3 uSunPos;
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  // The cloud map is grayscale (white clouds on a dark sky): luminance is
  // the cloud density.
  float density = texture2D(uClouds, vUv).r;
  if (density < 0.03) discard;
  vec3 toSun = normalize(uSunPos - vWorldPosition);
  float day = smoothstep(-0.18, 0.32, dot(normalize(vWorldNormal), toSun));
  vec3 color = vec3(0.05 + 0.95 * day); // night-side clouds stay faint
  gl_FragColor = vec4(color, density * 0.92);
}
`;

const ATMO_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uStrength;
uniform vec3 uSunPos;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  vec3 normal = normalize(vWorldNormal);
  vec3 viewDir = normalize(cameraPosition - vWorldPosition);
  vec3 toSun = normalize(uSunPos - vWorldPosition);
  // Fresnel rim: strongest at the silhouette, fading across the disc.
  float rim = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.2);
  // Brightest on the sun-facing limb; the night-side limb fades out.
  float sunFacing = smoothstep(-0.35, 0.6, dot(normal, toSun));
  float alpha = rim * sunFacing * uStrength;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, alpha); // additive: contributes uColor × alpha
}
`;

// ---------------------------------------------------------------------------
// Deterministic procedural fallbacks
// ---------------------------------------------------------------------------

/** FNV-1a string hash → 32-bit seed (fallbacks are seeded from the logical name). */
function seedFromString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}

/** Integer lattice hash → [0, 1); x wraps with `period` so equirect maps stay seam-free. */
function latticeHash(x, y, period, seed) {
  const wx = ((x % period) + period) % period;
  let n = Math.imul(wx, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
  n = Math.imul(n ^ (n >>> 15), 0x2545f491);
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
}

/** Bilinear value noise at (x, y); x is periodic over `period` cells. */
function valueNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = latticeHash(xi, yi, period, seed);
  const b = latticeHash(xi + 1, yi, period, seed);
  const c = latticeHash(xi, yi + 1, period, seed);
  const d = latticeHash(xi + 1, yi + 1, period, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Deterministic procedural stand-in for a failed texture load: 64×32 RGBA
 * two-octave noise seeded from the logical name, tinted per map role.
 * Color-space handling mirrors scene.js (sRGB for color maps, linear for
 * data maps).
 */
function makeProceduralTexture(logicalName, accentHex) {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);
  const seed = seedFromString(logicalName);
  const baseR = (accentHex >> 16) & 0xff;
  const baseG = (accentHex >> 8) & 0xff;
  const baseB = accentHex & 0xff;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const v = y / height;
      const n = 0.62 * valueNoise(u * 6, v * 3, 6, seed)
        + 0.38 * valueNoise(u * 14, v * 7, 14, seed ^ 0x9e3779b9);
      let r, g, b;
      if (logicalName === 'earth_nightmap') {
        // Dark sky with sparse warm city glow.
        const lights = n > 0.62 ? (n - 0.62) / 0.38 : 0;
        r = 18 + 200 * lights;
        g = 14 + 150 * lights;
        b = 10 + 70 * lights;
      } else if (logicalName === 'earth_specular') {
        const m = 60 + 120 * n; // mid-gray "oceans"
        r = m; g = m; b = m;
      } else if (logicalName === 'earth_normal') {
        r = 127 + (n - 0.5) * 24; // mostly-flat relief, never NaN-lighting
        g = 127 + (n - 0.5) * 24;
        b = 255;
      } else if (logicalName === 'earth_clouds') {
        r = 255 * n; g = r; b = r; // white cloud density
      } else {
        r = baseR * (0.55 + 0.7 * n);
        g = baseG * (0.55 + 0.7 * n);
        b = baseB * (0.55 + 0.7 * n);
      }
      const i = (y * width + x) * 4;
      data[i] = Math.max(0, Math.min(255, Math.round(r)));
      data[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[i + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  if (!LINEAR_FALLBACK_NAMES.has(logicalName)) texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** 1×1 accent tint — the placeholder a body wears until its map loads. */
function makeTintTexture(accentHex, linear = false) {
  const texture = new THREE.DataTexture(
    new Uint8Array([(accentHex >> 16) & 0xff, (accentHex >> 8) & 0xff, accentHex & 0xff, 255]),
    1, 1, THREE.RGBAFormat,
  );
  if (!linear) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** 1×1 fully transparent black — clouds stay invisible until they load. */
function makeInvisibleTexture() {
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {{scene: THREE.Scene, texSet: string, tier: string,
 *          camera: THREE.Camera, forceFail?: string}} opts
 *   `tier` and `camera` are accepted for interface stability (T7 renders
 *   identically across tiers; belt/star counts are tier-driven elsewhere).
 *   `forceFail` carries main.js's ?texfail= hook through to every
 *   loadTexture call (interface extension: the hook must reach all loads).
 * @returns {{group: THREE.Group,
 *            bodies: Map<string, {object3D: THREE.Group,
 *                                 update(dtSeconds: number, simDays: number): void}>,
 *            getPosition(name: string, out: THREE.Vector3): THREE.Vector3,
 *            hitTargets: THREE.Mesh[]}}
 *   The Map holds the 9 orbiting bodies (8 planets + Moon); the Sun is
 *   sun.js's — getPosition still resolves 'sun' (world origin) so every
 *   name a later task references works. `hitTargets` holds 10 meshes:
 *   the Sun's pick sphere (added after the loop) + one per orbiting body.
 */
export function createBodies({ scene, texSet, tier, camera, forceFail }) {
  const group = new THREE.Group();
  group.name = 'bodies';
  scene.add(group);

  const bodies = new Map();
  const hitTargets = [];

  // Shared, allocation-free scratch for the update paths (iOS discipline).
  const sunPosUniform = { value: SUN_POSITION };
  const orbitScratch = { x: 0, y: 0, z: 0 };
  const parentScratch = { x: 0, y: 0, z: 0 };

  // Shared hit-sphere resources (scaled per body).
  const hitGeometry = new THREE.SphereGeometry(1, 12, 8);
  const hitMaterial = new THREE.MeshBasicMaterial();

  /**
   * Wire one texture slot: `initial` shows while the load is in flight;
   * success swaps (and disposes the placeholder); rejection warns exactly
   * once — never errors — and installs the procedural substitute.
   */
  function attachMap(material, uniformName, logicalName, bodyName, initial) {
    material.uniforms[uniformName].value = initial;
    loadTexture(logicalName, texSet, { forceFail })
      .then((texture) => {
        const previous = material.uniforms[uniformName].value;
        material.uniforms[uniformName].value = texture;
        if (previous && previous !== texture) previous.dispose();
      })
      .catch((error) => {
        console.warn(
          `[solar-system] texture "${logicalName}" unavailable; procedural fallback for ${bodyName}.`,
          error,
        );
        const previous = material.uniforms[uniformName].value;
        const fallback = makeProceduralTexture(logicalName, BODIES[bodyName].accentHex);
        material.uniforms[uniformName].value = fallback;
        if (previous && previous !== fallback) previous.dispose();
      });
  }

  for (const [name, def] of Object.entries(BODIES)) {
    if (def.orbit === null) continue; // the Sun: sun.js owns its visuals; its pick sphere is added below the loop

    const radius = def.radius;
    const isEarth = def.kind === 'earth';

    // --- nodes ----------------------------------------------------------------
    const bodyGroup = new THREE.Group(); // outer node: orbit position + axial tilt
    bodyGroup.name = name;
    bodyGroup.rotation.z = (def.rotation.tiltDeg * Math.PI) / 180;

    const spinNode = new THREE.Group(); // inner node: the spin
    bodyGroup.add(spinNode);

    const spinRate = (TAU / def.rotation.periodSeconds) * (def.rotation.retrograde ? -1 : 1);
    const cloudRate = spinRate * CLOUD_SPIN_FACTOR;

    // --- surface ----------------------------------------------------------------
    const dayMapName = name === 'earth' ? 'earth_daymap' : name;
    const surfaceMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: null },
        uSunPos: sunPosUniform,
        ...(isEarth && {
          uNightMap: { value: null },
          uSpecularMap: { value: null },
          uNormalMap: { value: null },
        }),
      },
      vertexShader: BODY_VERTEX_SHADER,
      fragmentShader: SURFACE_FRAGMENT_SHADER,
      defines: isEarth ? { EARTH_EXTRAS: '' } : {},
    });
    const surface = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), surfaceMaterial);
    spinNode.add(surface);

    attachMap(surfaceMaterial, 'uMap', dayMapName, name, makeTintTexture(def.accentHex));
    if (isEarth) {
      // All four Earth extras: night lights, ocean specular, normal relief.
      attachMap(surfaceMaterial, 'uNightMap', 'earth_nightmap', name, makeTintTexture(0x14141e));
      attachMap(surfaceMaterial, 'uSpecularMap', 'earth_specular', name, makeTintTexture(0x808080, true));
      attachMap(surfaceMaterial, 'uNormalMap', 'earth_normal', name, makeTintTexture(0x7f7fff, true));
    }

    // --- cloud shell (Earth) ------------------------------------------------------
    let cloudNode = null;
    if (isEarth) {
      cloudNode = new THREE.Group();
      const cloudMaterial = new THREE.ShaderMaterial({
        uniforms: {
          uClouds: { value: null },
          uSunPos: sunPosUniform,
        },
        vertexShader: BODY_VERTEX_SHADER,
        fragmentShader: CLOUD_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      });
      const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * CLOUD_SCALE, 48, 32), cloudMaterial);
      cloudMesh.renderOrder = 1; // over the surface, under the atmosphere
      cloudNode.add(cloudMesh);
      bodyGroup.add(cloudNode);
      attachMap(cloudMaterial, 'uClouds', 'earth_clouds', name, makeInvisibleTexture());
    }

    // --- atmosphere rim shell -----------------------------------------------------
    if (def.atmosphere) {
      const atmoMaterial = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(def.atmosphere.colorHex) },
          uStrength: { value: def.atmosphere.strength },
          uSunPos: sunPosUniform,
        },
        vertexShader: BODY_VERTEX_SHADER,
        fragmentShader: ATMO_FRAGMENT_SHADER,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      });
      const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * ATMO_SCALE, 48, 32), atmoMaterial);
      atmoMesh.renderOrder = 2; // additive glow draws over clouds/rings
      bodyGroup.add(atmoMesh);
    }

    // --- Saturn's rings -------------------------------------------------------------
    let rings = null;
    if (Object.hasOwn(def.textures, 'ring_alpha')) {
      rings = createRings({ texSet, planetRadius: radius, forceFail });
      rings.mesh.renderOrder = 1;
      bodyGroup.add(rings.mesh); // tilted with the planet, not spinning with it
    }

    // --- hit sphere (T11 raycasting) ------------------------------------------------
    // r187's Raycaster ignores `visible`, so an invisible mesh still gets
    // hit — zero render cost, full pickability.
    const hitMesh = new THREE.Mesh(hitGeometry, hitMaterial);
    hitMesh.scale.setScalar(Math.max(radius * HIT_RADIUS_FACTOR, HIT_RADIUS_MIN));
    hitMesh.visible = false;
    hitMesh.userData.bodyName = name;
    bodyGroup.add(hitMesh);
    hitTargets.push(hitMesh);

    // --- update -------------------------------------------------------------------------
    const parentDef = def.parent ? BODIES[def.parent] : null;
    function update(dtSeconds, simDays) {
      if (parentDef) {
        // Moon: parent's orbit position + this body's relative offset — both
        // from the pure orbit math, so update order never matters.
        orbitPosition(parentDef, simDays, parentScratch);
        orbitPosition(def, simDays, orbitScratch);
        bodyGroup.position.set(
          parentScratch.x + orbitScratch.x,
          parentScratch.y + orbitScratch.y,
          parentScratch.z + orbitScratch.z,
        );
      } else {
        orbitPosition(def, simDays, orbitScratch);
        bodyGroup.position.set(orbitScratch.x, orbitScratch.y, orbitScratch.z);
      }
      spinNode.rotation.y += spinRate * dtSeconds;
      if (cloudNode) cloudNode.rotation.y += cloudRate * dtSeconds;
      if (rings) rings.update();
    }

    bodies.set(name, { object3D: bodyGroup, update });
    group.add(bodyGroup);
  }

  // The Sun's pick sphere (owner request 2026-12-19: the Sun is selectable).
  // sun.js still owns the Sun's VISUALS; this is input geometry only — the
  // same invisible-mesh pattern as the planets (r187 raycasts invisible
  // objects; zero render cost). Radius ruled at 10: disc 8 + margin, and
  // strictly inside Mercury's orbit (16) so inner-space taps keep releasing.
  const sunHit = new THREE.Mesh(hitGeometry, hitMaterial);
  sunHit.scale.setScalar(SUN_HIT_RADIUS);
  sunHit.visible = false;
  sunHit.userData.bodyName = 'sun';
  group.add(sunHit); // group sits at the world origin
  hitTargets.push(sunHit);

  /**
   * Resolve a body's current world position into `out` (Vector3-like).
   * Covers every name a later task references: the 8 planets, 'moon'
   * (composed with Earth), and 'sun' (world origin). Reads the scene graph,
   * so call it after the bodies' update() for the current frame.
   */
  function getPosition(name, out) {
    if (name === 'sun') return out.set(0, 0, 0);
    const entry = bodies.get(name);
    if (!entry) throw new Error(`Unknown body: ${name}`);
    return out.copy(entry.object3D.position);
  }

  return { group, bodies, getPosition, hitTargets };
}
