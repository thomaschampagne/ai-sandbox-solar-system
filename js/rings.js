/**
 * js/rings.js — Saturn's ring system: a remapped-UV RingGeometry sampling
 * the 8192×500 RGBA strip (radial coordinate → u), with radial lighting,
 * back-side translucency dimming, and an analytic planet shadow.
 *
 * Browser-only module; top level is DOM-free. The planet sits at the
 * rings' group origin and the Sun at the world origin (task brief), which
 * is what makes the analytic shadow a few lines of vector math.
 */

import * as THREE from 'three';
import { loadTexture } from './scene.js';

const RING_INNER = 1.24;   // × planet radius (task brief)
const RING_OUTER = 2.27;  // × planet radius (task brief)
const RING_SEGMENTS = 128; // theta segments (task brief)
const BACK_SIDE_DIM = 0.5;    // brightness multiplier when viewed from below the plane
const UMBRA_MULTIPLIER = 0.15; // ring brightness deep inside the planet shadow

// ---------------------------------------------------------------------------
// GLSL — template strings only, per task brief
// ---------------------------------------------------------------------------

const RING_VERTEX_SHADER = `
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

const RING_FRAGMENT_SHADER = `
uniform sampler2D uRingMap;
uniform vec3 uSunPos;
uniform vec3 uPlanetCenter;
uniform float uPlanetRadius;
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  // The strip is 1-D along its width: radial coordinate → u, fixed mid-row v.
  vec4 strip = texture2D(uRingMap, vec2(vUv.x, 0.5));
  if (strip.a < 0.004) discard;

  vec3 toSun = normalize(uSunPos - vWorldPosition);
  vec3 planeNormal = normalize(vWorldNormal); // RingGeometry's +Z, world-space

  // Radial lighting: the thin plane scatters most when the Sun is above the
  // ring plane, least edge-on.
  float light = 0.45 + 0.55 * abs(dot(planeNormal, toSun));

  // Translucency dimming on the back side (viewed from below the plane).
  vec3 viewDir = normalize(cameraPosition - vWorldPosition);
  float facing = dot(planeNormal, viewDir);
  light *= mix(${BACK_SIDE_DIM}, 1.0, smoothstep(-0.2, 0.2, facing));

  // Analytic planet shadow: the fragment darkens when the line toward the
  // Sun passes within planetRadius of the planet center. Fragments on the
  // sun-facing side project the center "behind" them (along ≤ 0), so the
  // clamped projection leaves them lit automatically.
  vec3 toCenter = uPlanetCenter - vWorldPosition;
  float along = max(dot(toCenter, toSun), 0.0);
  vec3 closest = vWorldPosition + toSun * along;
  float centerDist = length(uPlanetCenter - closest);
  float shadow = smoothstep(uPlanetRadius * 0.82, uPlanetRadius * 1.18, centerDist);
  light *= mix(${UMBRA_MULTIPLIER}, 1.0, shadow);

  vec3 color = strip.rgb * light;
  gl_FragColor = vec4(color, strip.a);
}
`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Deterministic banded fallback strip (128×1) — used as the initial map and
 * kept when the real ring_alpha load fails (warn once, never error). The
 * ring_alpha map is linear data, so no colorSpace is set.
 */
function makeFallbackStrip() {
  const width = 128;
  const data = new Uint8Array(width * 4);
  for (let x = 0; x < width; x += 1) {
    const u = x / (width - 1);
    const band = 0.5 + 0.5 * Math.sin(u * 41.0) * Math.sin(u * 13.0 + 2.1);
    const edge = Math.min(1, u * 8) * Math.min(1, (1 - u) * 8); // fade the strip ends
    const i = x * 4;
    data[i] = Math.round(150 + 40 * band);
    data[i + 1] = Math.round(138 + 36 * band);
    data[i + 2] = Math.round(120 + 30 * band);
    data[i + 3] = Math.round(255 * (0.25 + 0.55 * band) * edge);
  }
  const texture = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {{texSet: string, planetRadius: number, forceFail?: string}} opts
 *   `forceFail` carries main.js's ?texfail= hook through to loadTexture
 *   (interface extension: the hook must reach every texture load).
 * @returns {{mesh: THREE.Mesh, update(): void}} — `update()` refreshes the
 *   planet-center uniform; call it after the owning body moved this frame.
 */
export function createRings({ texSet, planetRadius, forceFail }) {
  const inner = planetRadius * RING_INNER;
  const outer = planetRadius * RING_OUTER;

  const geometry = new THREE.RingGeometry(inner, outer, RING_SEGMENTS, 1);
  // Remap UVs: RingGeometry's default planar UVs are useless for a 1-D
  // strip — u becomes the radial coordinate (inner → 0, outer → 1).
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const scratch = new THREE.Vector3(); // build-time only
  for (let i = 0; i < position.count; i += 1) {
    scratch.fromBufferAttribute(position, i);
    const radius = Math.hypot(scratch.x, scratch.y); // RingGeometry lies in XY
    uv.setXY(i, (radius - inner) / (outer - inner), 0.5);
  }
  uv.needsUpdate = true;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uRingMap: { value: makeFallbackStrip() },
      uSunPos: { value: new THREE.Vector3(0, 0, 0) }, // the Sun anchors the world origin
      uPlanetCenter: { value: new THREE.Vector3() },   // refreshed by update()
      uPlanetRadius: { value: planetRadius },
    },
    vertexShader: RING_VERTEX_SHADER,
    fragmentShader: RING_FRAGMENT_SHADER,
    side: THREE.DoubleSide, // visible from above and below the plane
    transparent: true,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2; // RingGeometry is in XY → lay it flat in XZ
  mesh.name = 'rings';

  // Fallback discipline (review-focus #2): a failed load warns exactly once
  // and the banded strip stays — the rings still render.
  loadTexture('ring_alpha', texSet, { forceFail })
    .then((texture) => {
      const previous = material.uniforms.uRingMap.value;
      material.uniforms.uRingMap.value = texture;
      if (previous) previous.dispose();
    })
    .catch((error) => {
      console.warn('[solar-system] texture "ring_alpha" unavailable; banded fallback in use.', error);
    });

  const planetCenterScratch = new THREE.Vector3();
  function update() {
    // The planet sits at the rings' group origin; getWorldPosition refreshes
    // ancestor matrices, so this is fresh right after the body moved.
    mesh.getWorldPosition(planetCenterScratch);
    material.uniforms.uPlanetCenter.value.copy(planetCenterScratch);
  }

  return { mesh, update };
}
