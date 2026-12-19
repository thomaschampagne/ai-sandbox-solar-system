/**
 * js/scene.js — renderer, camera, controls, lights, texture loading, skybox.
 *
 * Browser-only module: main.js loads it (dynamically) after the feature
 * guard. Top level is DOM-free — constants and function declarations only;
 * every three.js object is created inside a function.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SCALE, texturePath } from './data.js';

// ---------------------------------------------------------------------------
// Pixel-ratio caps (DESIGN.md "Performance & robustness")
// ---------------------------------------------------------------------------

/** Per-tier devicePixelRatio caps. */
const TIER_PIXEL_CAPS = { high: 1.75, medium: 1.25, low: 1.0 };

/** The mobile profile is capped at 1.5 even on a higher tier. */
const MOBILE_PIXEL_CAP = 1.5;

/** Maps that are NOT color data — they stay linear (no sRGB decode). */
const LINEAR_LOGICAL_NAMES = new Set(['ring_alpha', 'earth_specular', 'earth_normal']);

// The renderer created by createSceneRoot(); loadTexture() reads its max
// anisotropy from here. Boot order (main.js) guarantees createSceneRoot()
// runs before any loadTexture() call.
let activeRenderer = null;

/**
 * Effective devicePixelRatio for a tier + texture set:
 * min(devicePixelRatio, tierCap, mobileProfile ? 1.5 : ∞).
 * Read at call time so boot and the watchdog's onTier share one rule.
 */
export function pixelRatioFor(tier, texSet) {
  const tierCap = TIER_PIXEL_CAPS[tier] !== undefined ? TIER_PIXEL_CAPS[tier] : TIER_PIXEL_CAPS.high;
  const cap = texSet === 'mobile' ? Math.min(tierCap, MOBILE_PIXEL_CAP) : tierCap;
  return Math.min(window.devicePixelRatio || 1, cap);
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

/**
 * Load a logical texture name from the given set → Promise<THREE.Texture>.
 *
 * - Color maps get THREE.SRGBColorSpace (everything except ring_alpha,
 *   earth_specular, earth_normal — those are linear data).
 * - Anisotropy: min(4, renderer max).
 * - wrapS repeats so equirectangular maps hide the sphere seam.
 * - `forceFail === logicalName` rejects immediately: the `?texfail=<name>`
 *   test hook (T7's fallback test drives it).
 */
export function loadTexture(logicalName, texSet, { forceFail } = {}) {
  if (forceFail === logicalName) {
    return Promise.reject(new Error(`[texfail hook] "${logicalName}" was force-failed`));
  }
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      texturePath(logicalName, texSet), // unknown name/set throws → rejection
      (texture) => {
        if (!LINEAR_LOGICAL_NAMES.has(logicalName)) texture.colorSpace = THREE.SRGBColorSpace;
        const maxAnisotropy = activeRenderer ? activeRenderer.capabilities.getMaxAnisotropy() : 4;
        texture.anisotropy = Math.min(4, maxAnisotropy);
        texture.wrapS = THREE.RepeatWrapping;
        resolve(texture);
      },
      undefined,
      (error) => reject(error),
    );
  });
}

// ---------------------------------------------------------------------------
// Scene root
// ---------------------------------------------------------------------------

/**
 * Build renderer + scene + camera + controls + lights.
 *
 * Camera starts at (0, 45, 120) looking at the origin — the T9 director
 * takes over from there. `overrides` is accepted for interface stability;
 * the scene root consumes nothing from it (main.js routes ?texfail to
 * loadTexture; T9/T10 consume ?idle / ?fallback).
 */
export function createSceneRoot({ canvas, profile, overrides }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace; // r187 default; pinned explicitly
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(pixelRatioFor(profile.tier, profile.texSet));
  renderer.setSize(window.innerWidth, window.innerHeight);
  activeRenderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000); // fallback behind the skybox

  const { fov, near, far } = SCALE.camera;
  const camera = new THREE.PerspectiveCamera(fov, window.innerWidth / window.innerHeight, near, far);
  camera.position.set(0, 45, 120);
  camera.lookAt(0, 0, 0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 2;
  controls.maxDistance = 400;
  controls.rotateSpeed = 0.5;
  controls.target.set(0, 0, 0);
  controls.update();

  // Lighting (DESIGN.md): PointLight at the Sun with decay 0 — physical
  // falloff would leave outer planets black at the compressed distances —
  // plus a very low ambient fill.
  const sunLight = new THREE.PointLight(0xfff4e6, 3, 0, 0);
  sunLight.position.set(0, 0, 0);
  scene.add(sunLight);
  scene.add(new THREE.AmbientLight(0x334466, 0.25));

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function render() {
    controls.update(); // damping needs a per-frame update
    renderer.render(scene, camera);
  }

  return { renderer, scene, camera, controls, resize, render };
}

// ---------------------------------------------------------------------------
// Skybox
// ---------------------------------------------------------------------------

/**
 * BackSide sphere for the equirectangular Milky Way panorama at
 * SCALE.skyboxRadius. The slow drift is handled by starfield.js; this
 * just returns the mesh.
 */
export function makeSkybox(texture) {
  const geometry = new THREE.SphereGeometry(SCALE.skyboxRadius, 64, 32);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.BackSide,
    depthWrite: false,
  });
  return new THREE.Mesh(geometry, material);
}
