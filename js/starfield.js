/**
 * js/starfield.js — foreground point-sprite stars with shader twinkle,
 * occasional meteor streaks, and the slow skybox drift.
 *
 * Browser-only module; top level is DOM-free (constants + functions only).
 * Star colors come from js/sim.js's blackbody curve-fit (pure module).
 * All output is linear HDR additive — T8's OutputPass owns the final
 * tone map + sRGB encode.
 */

import * as THREE from 'three';
import { temperatureToRGB } from './sim.js';

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------

const STAR_COUNTS = { high: 8000, medium: 5000, low: 3000 };
const SHELL_INNER = 900;    // star shell radii, scene units
const SHELL_OUTER = 1800;
const DRIFT_SPEED = 0.004;  // skybox yaw rad/s (~26 min per revolution)

const METEOR_POOL_SIZE = 3;
const METEOR_MIN_GAP = 20;        // seconds between shots, per meteor
const METEOR_MAX_GAP = 60;
const METEOR_CROSS_SECONDS = 0.8; // time to cross the shell

// ---------------------------------------------------------------------------
// GLSL — template strings only, per task brief
// ---------------------------------------------------------------------------

const STAR_VERTEX_SHADER = `
attribute float aSize;
attribute float aBright;
attribute float aPhase;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  // Per-star twinkle rate + phase → organic shimmer, never a uniform pulse.
  float rate = 1.2 + fract(aPhase * 7.31) * 2.4;
  float twinkle = 1.0 + 0.22 * sin(uTime * rate + aPhase * 6.28318);

  gl_PointSize = aSize * uPixelRatio;
  vColor = aColor * aBright * twinkle;
}
`;

const STAR_FRAGMENT_SHADER = `
varying vec3 vColor;

void main() {
  vec2 offset = gl_PointCoord - vec2(0.5);
  float d = length(offset) * 2.0; // 0 center → 1 sprite edge
  float alpha = exp(-d * d * 2.6) * (1.0 - smoothstep(0.6, 1.0, d));
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vColor, alpha); // additive: contributes vColor * alpha
}
`;

const METEOR_VERTEX_SHADER = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const METEOR_FRAGMENT_SHADER = `
uniform float uOpacity;
varying vec2 vUv;

void main() {
  float across = 1.0 - abs(vUv.y - 0.5) * 2.0; // 1 streak core → 0 edges
  float core = across * across;                // soft thin line
  float along = smoothstep(0.0, 0.7, vUv.x);   // dim tail (x=0) → bright head
  float alpha = core * along * uOpacity;
  if (alpha < 0.004) discard;
  vec3 color = vec3(0.72, 0.82, 1.0) * 1.7;    // cool white-blue, HDR-ish
  gl_FragColor = vec4(color, alpha);
}
`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Uniform random direction on the unit sphere (Archimedes), written to out. */
function randomDirection(out) {
  const u = Math.random() * 2 - 1;
  const phi = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return out.set(s * Math.cos(phi), u, s * Math.sin(phi));
}

/** Random meteor gap: 20–60 s. */
function randomGap() {
  return METEOR_MIN_GAP + Math.random() * (METEOR_MAX_GAP - METEOR_MIN_GAP);
}

function starCountFor(tier) {
  return STAR_COUNTS[tier] !== undefined ? STAR_COUNTS[tier] : STAR_COUNTS.high;
}

/** Star geometry: positions on the 900–1800 shell, spectral colors, varied size/brightness/phase. */
function buildStarGeometry(count) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const brights = new Float32Array(count);
  const phases = new Float32Array(count);
  const dir = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    randomDirection(dir);
    const radius = SHELL_INNER + Math.random() * (SHELL_OUTER - SHELL_INNER);
    positions[i * 3] = dir.x * radius;
    positions[i * 3 + 1] = dir.y * radius;
    positions[i * 3 + 2] = dir.z * radius;

    const [r, g, b] = temperatureToRGB(2500 + Math.random() * 9500); // K
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;

    sizes[i] = 0.8 + 1.9 * Math.pow(Math.random(), 2.4); // many small, few large
    brights[i] = 0.5 + 0.5 * Math.random();
    phases[i] = Math.random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aBright', new THREE.BufferAttribute(brights, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  return geometry;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {{scene: THREE.Scene, tier: string, texSet: string,
 *          skybox?: THREE.Mesh|null}} opts
 *   `texSet` is accepted for interface stability; star density is tier-driven.
 *   `skybox` (optional) gets the slow yaw drift each update().
 * @returns {{update(dtSeconds: number): void, setTier(tier: string): void,
 *            setPixelRatio(ratio: number): void, driftSpeed: number}}
 */
export function createStarfield({ scene, tier, texSet, skybox }) {
  let starCount = starCountFor(tier);
  let meteorsEnabled = tier !== 'low';
  let elapsed = 0;

  const starMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: window.devicePixelRatio || 1 },
    },
    vertexShader: STAR_VERTEX_SHADER,
    fragmentShader: STAR_FRAGMENT_SHADER,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    toneMapped: false, // emissive sky element; T8's OutputPass maps the frame
  });

  const points = new THREE.Points(buildStarGeometry(starCount), starMaterial);
  points.frustumCulled = false; // the shell surrounds the camera; culling gains nothing
  scene.add(points);

  // --- meteors: pool of thin additive streak planes ------------------------
  const meteorGeometry = new THREE.PlaneGeometry(1, 1);
  const tmpDir = new THREE.Vector3();
  const tmpAxis = new THREE.Vector3();
  const tmpTangent = new THREE.Vector3();
  const tmpMid = new THREE.Vector3();
  const tmpY = new THREE.Vector3();
  const tmpZ = new THREE.Vector3();
  const tmpBasis = new THREE.Matrix4();

  const meteors = [];
  for (let i = 0; i < METEOR_POOL_SIZE; i++) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: METEOR_VERTEX_SHADER,
      fragmentShader: METEOR_FRAGMENT_SHADER,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
      side: THREE.DoubleSide, // orientation math can flip the normal; stay visible
    });
    const mesh = new THREE.Mesh(meteorGeometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false; // extent is transform-driven; skip culling surprises
    scene.add(mesh);
    meteors.push({
      mesh,
      material,
      active: false,
      t: 0,
      nextIn: randomGap(),
      from: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      distance: 0,
    });
  }

  function fireMeteor(m) {
    randomDirection(tmpDir); // unit start direction
    const radius = 1100 + Math.random() * 500; // just inside the star shell
    m.from.copy(tmpDir).multiplyScalar(radius);

    // Tangential travel direction: cross with a random axis, guarding the
    // (unlikely) near-parallel case.
    tmpAxis.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    if (tmpAxis.lengthSq() < 0.01) tmpAxis.set(0, 1, 0);
    tmpAxis.normalize();
    tmpTangent.crossVectors(tmpDir, tmpAxis);
    if (tmpTangent.lengthSq() < 1e-6) {
      // Degenerate (axis ∥ start direction): cross with the cardinal axis
      // least aligned to tmpDir — |cross|² = 1 − dᵢ² ≥ 2/3 there, never 0.
      const ax = Math.abs(tmpDir.x);
      const ay = Math.abs(tmpDir.y);
      const az = Math.abs(tmpDir.z);
      if (ax <= ay && ax <= az) tmpTangent.set(1, 0, 0);
      else if (ay <= az) tmpTangent.set(0, 1, 0);
      else tmpTangent.set(0, 0, 1);
      tmpTangent.cross(tmpDir);
    }
    m.dir.copy(tmpTangent).normalize();

    const arcAngle = 0.18 + Math.random() * 0.22; // radians crossed over the span
    m.distance = arcAngle * radius;

    // Orientation: X along travel, Y = radial × travel, Z ≈ radial → the
    // plane faces outward from the origin, i.e. face-on to a viewer near
    // the system's center.
    tmpMid.copy(m.from).addScaledVector(m.dir, m.distance * 0.5).normalize();
    tmpY.crossVectors(tmpMid, m.dir).normalize();
    tmpZ.crossVectors(m.dir, tmpY).normalize();
    tmpBasis.makeBasis(m.dir, tmpY, tmpZ);
    m.mesh.quaternion.setFromRotationMatrix(tmpBasis);
    m.mesh.scale.set(70 + Math.random() * 70, 1.6 + Math.random() * 1.4, 1);

    m.mesh.position.copy(m.from);
    m.material.uniforms.uOpacity.value = 0;
    m.mesh.visible = true;
    m.active = true;
    m.t = 0;
  }

  function updateMeteor(m, dt) {
    if (!m.active) {
      if (!meteorsEnabled) return;
      m.nextIn -= dt;
      if (m.nextIn <= 0) fireMeteor(m);
      return;
    }
    m.t += dt;
    const progress = m.t / METEOR_CROSS_SECONDS;
    if (progress >= 1) {
      m.active = false;
      m.mesh.visible = false;
      m.nextIn = randomGap();
      return;
    }
    m.mesh.position.copy(m.from).addScaledVector(m.dir, m.distance * progress);
    m.material.uniforms.uOpacity.value = Math.pow(Math.sin(Math.PI * progress), 0.8);
  }

  // --- public surface -------------------------------------------------------

  function update(dtSeconds) {
    elapsed += dtSeconds;
    starMaterial.uniforms.uTime.value = elapsed;
    if (skybox) skybox.rotation.y += DRIFT_SPEED * dtSeconds; // very slow drift
    for (const meteor of meteors) updateMeteor(meteor, dtSeconds);
  }

  function setTier(nextTier) {
    const count = starCountFor(nextTier);
    if (count !== starCount) {
      starCount = count;
      points.geometry.dispose();
      points.geometry = buildStarGeometry(count);
    }
    meteorsEnabled = nextTier !== 'low'; // tier low: no meteors at all
    if (!meteorsEnabled) {
      for (const m of meteors) {
        m.active = false;
        m.mesh.visible = false;
        m.nextIn = randomGap(); // re-promotion must not fire instantly
      }
    }
  }

  // Refresh the star point-size scale from the renderer's live pixel ratio.
  // main.js calls this in the tier path right after renderer.setPixelRatio():
  // the boot-time window.devicePixelRatio default drifts from the capped tier
  // ratio, so star point sizes would otherwise mismatch after a watchdog step.
  function setPixelRatio(ratio) {
    starMaterial.uniforms.uPixelRatio.value = ratio;
  }

  return { update, setTier, setPixelRatio, driftSpeed: DRIFT_SPEED };
}
