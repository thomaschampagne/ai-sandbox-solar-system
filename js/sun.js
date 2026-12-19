/**
 * js/sun.js — the Sun: emissive surface shader (FBM granulation, limb
 * darkening, chromospheric flicker) plus layered additive corona
 * billboards. Fully unlit; drives the bloom in T8.
 *
 * Browser-only module; top level is DOM-free. GLSL lives in template
 * strings below; every three.js object is created inside createSun().
 * All output is linear HDR — T8's OutputPass owns the final tone map +
 * sRGB encode.
 */

import * as THREE from 'three';
import { BODIES } from './data.js';
import { loadTexture } from './scene.js';

const SUN_RADIUS = BODIES.sun.radius; // 8 scene units
const SPIN_RADIANS_PER_SECOND = (Math.PI * 2) / BODIES.sun.rotation.periodSeconds;

// Surface brightness multiplier: keeps the disc above the bloom threshold
// (0.85, T8) so the Sun and corona — not the planets — drive the bloom,
// while leaving headroom for granulation contrast after ACES (owner report
// 2026-12-19: 1.9 washed the disc into a flat white blob).
const SURFACE_INTENSITY = 1.45;

/**
 * Corona layers, inner → outer. The halo peak alpha (≈ strength × 1.49 at
 * d≈0.35) stays above the bloom threshold (0.85, T8) for the inner two
 * layers; the outer layer is a faint wide wash. Desynchronized
 * pulse speeds/phases keep the breathing from reading as one unit.
 * Strengths rebalanced 2026-12-19 (owner report: the additive stack flooded
 * the frame and drowned the disc's granulation).
 */
const CORONA_LAYERS = [
  { scale: 4.4, color: [1.0, 0.82, 0.55], strength: 0.85, pulseSpeed: 0.50, pulseAmp: 0.045, phase: 0.0 },
  { scale: 6.2, color: [1.0, 0.66, 0.35], strength: 0.62, pulseSpeed: 0.33, pulseAmp: 0.060, phase: 2.1 },
  { scale: 8.5, color: [1.0, 0.55, 0.28], strength: 0.30, pulseSpeed: 0.21, pulseAmp: 0.070, phase: 4.2 },
];

// ---------------------------------------------------------------------------
// GLSL — template strings only, per task brief
// ---------------------------------------------------------------------------

const SUN_VERTEX_SHADER = `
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

const SUN_FRAGMENT_SHADER = `
uniform sampler2D uMap;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 4-octave fBm — convective granulation cells.
float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = p * 2.03 + vec2(17.31, 9.26);
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  // Two scrolled fBm layers: coarse cells + finer counter-drifting speckle.
  vec2 scroll = vec2(uTime * 0.010, uTime * 0.006);
  float coarse = fbm(vUv * vec2(22.0, 11.0) + scroll);
  float fine = fbm(vUv * vec2(60.0, 30.0) - scroll * 1.7);
  float granules = coarse * 0.62 + fine * 0.38;

  vec3 surface = texture2D(uMap, vUv).rgb; // sRGB map → linear via SRGB8_ALPHA8
  vec3 warmRamp = mix(vec3(0.85, 0.25, 0.04), vec3(1.0, 0.86, 0.55), granules);
  vec3 color = surface * (0.72 + 0.55 * granules);
  color = mix(color, color * warmRamp * 1.9, 0.35 * granules);

  // Limb darkening: foreshortened line of sight near the silhouette.
  vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
  float ndv = clamp(dot(normalize(vWorldNormal), viewDirection), 0.0, 1.0);
  float limb = 0.35 + 0.65 * pow(ndv, 0.55);

  // Subtle chromospheric flicker (incommensurable sines → no visible loop).
  float flicker = 1.0
    + 0.030 * sin(uTime * 2.7) * sin(uTime * 5.3 + 1.7)
    + 0.018 * sin(uTime * 11.3 + 0.4);

  gl_FragColor = vec4(color * limb * flicker * uIntensity, 1.0);
}
`;

const CORONA_VERTEX_SHADER = `
varying vec2 vUv;

void main() {
  vUv = uv;
  // View-space billboard: expand the unit quad around the object's
  // view-space center, ignoring model rotation — the corona must never
  // inherit the Sun's spin.
  vec4 viewCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec2 scale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  viewCenter.xy += position.xy * scale;
  gl_Position = projectionMatrix * viewCenter;
}
`;

const CORONA_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uStrength;
varying vec2 vUv;

void main() {
  float d = length(vUv - vec2(0.5)) * 2.0; // 0 center → 1 quad edge
  float x = (d - 0.40) / 0.34;
  float halo = exp(-x * x);                 // ring hugging the solar limb
  float inner = (1.0 - smoothstep(0.30, 0.62, d)) * 0.55; // fill; the sphere occludes it
  // Radial envelope: forces alpha to zero before the quad boundary (d = 1 at
  // edge midpoints, sqrt(2) at corners). Without it the Gaussian skirt is
  // clipped by the finite billboard and reads as a hard SQUARE step on screen
  // (owner report 2026-12-19). tests/corona.test.js mirrors this expression.
  float env = 1.0 - smoothstep(0.60, 0.94, d);
  float alpha = (halo + inner) * env * uStrength;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, alpha); // additive: contributes uColor * alpha
}
`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** 1×1 warm tint so the Sun renders before/without its map. */
function makeFallbackTexture() {
  const data = new Uint8Array([255, 190, 120, 255]);
  const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {{scene: THREE.Scene, texSet: string, texture?: THREE.Texture|null}} opts
 *   `texture`: preloaded sun map (main.js's boot Promise.all passes it in —
 *   the documented `{scene, texSet}` signature stays valid). Omitted
 *   (undefined) → the module loads `sun` itself via loadTexture; explicit
 *   null → the caller already failed that load (e.g. ?texfail=sun), so the
 *   fallback tint stays instead of a side-channel retry.
 * @returns {{group: THREE.Group, update(dtSeconds: number): void}}
 */
export function createSun({ scene, texSet, texture }) {
  const group = new THREE.Group();
  group.name = 'sun';

  const surfaceGeometry = new THREE.SphereGeometry(SUN_RADIUS, 64, 48);
  const surfaceMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: makeFallbackTexture() },
      uTime: { value: 0 },
      uIntensity: { value: SURFACE_INTENSITY },
    },
    vertexShader: SUN_VERTEX_SHADER,
    fragmentShader: SUN_FRAGMENT_SHADER,
    toneMapped: false, // emissive; T8's OutputPass maps the final frame
  });
  const surface = new THREE.Mesh(surfaceGeometry, surfaceMaterial);
  group.add(surface);

  // Corona billboards — siblings of the spinning surface mesh.
  const coronaQuad = new THREE.PlaneGeometry(1, 1);
  const coronaLayers = CORONA_LAYERS.map((layer) => {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(layer.color[0], layer.color[1], layer.color[2]) },
        uStrength: { value: layer.strength },
      },
      vertexShader: CORONA_VERTEX_SHADER,
      fragmentShader: CORONA_FRAGMENT_SHADER,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(coronaQuad, material);
    mesh.frustumCulled = false; // extent is shader/transform-driven
    const baseScale = layer.scale * SUN_RADIUS;
    mesh.scale.set(baseScale, baseScale, 1);
    group.add(mesh);
    return { mesh, baseScale, pulseSpeed: layer.pulseSpeed, pulseAmp: layer.pulseAmp, phase: layer.phase };
  });

  scene.add(group);

  if (texture !== undefined) {
    // Explicit value from the caller: use it when present; null means the
    // caller already failed this load — keep the fallback tint, no retry.
    if (texture) surfaceMaterial.uniforms.uMap.value = texture;
  } else {
    loadTexture('sun', texSet)
      .then((loaded) => { surfaceMaterial.uniforms.uMap.value = loaded; })
      .catch(() => {
        console.warn('[solar-system] sun texture unavailable; using fallback tint.');
      });
  }

  let elapsed = 0;

  function update(dtSeconds) {
    elapsed += dtSeconds;
    surfaceMaterial.uniforms.uTime.value = elapsed;
    surface.rotation.y += SPIN_RADIANS_PER_SECOND * dtSeconds; // slow surface rotation
    for (const layer of coronaLayers) {
      const pulse = 1 + layer.pulseAmp * Math.sin(elapsed * layer.pulseSpeed + layer.phase);
      const s = layer.baseScale * pulse;
      layer.mesh.scale.set(s, s, 1);
    }
  }

  return { group, update };
}
