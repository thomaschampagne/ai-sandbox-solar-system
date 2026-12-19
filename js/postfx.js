/**
 * js/postfx.js — post-processing chain (T8): bloom + film grain + vignette.
 *
 * Chain (pinned by the task brief): RenderPass → UnrealBloomPass →
 * ShaderPass (custom grain + vignette) → OutputPass.
 *
 * Tone mapping / color space: the renderer keeps ACESFilmic + sRGB output
 * settings, but three.js applies tone mapping and output-color-space
 * conversion ONLY when rendering to the default framebuffer. RenderPass
 * writes the scene into the composer's HalfFloat (linear HDR) buffers, so
 * the scene stays linear (sun.js emits toneMapped:false linear HDR for
 * exactly this reason) and OutputPass owns the final tone map + sRGB
 * encode at the end of the chain.
 *
 * Scene MSAA: the renderer's antialias:true only covers the default
 * framebuffer, so the composer is built on custom HalfFloat render targets
 * carrying per-tier `samples` (see MSAA_SAMPLES) — setTier rebuilds them
 * via composer.reset() when the policy changes the sample count.
 *
 * Browser-only module: top level is DOM-free — constants, GLSL template
 * strings, and function declarations only; every three.js object is
 * created inside createPostFX().
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ---------------------------------------------------------------------------
// Pinned values (task brief / DESIGN.md)
// ---------------------------------------------------------------------------

/**
 * Bloom luminance threshold. Sun surface (~1.9×) and the inner corona
 * layers exceed it (sun.js constants are tuned for 0.85); planet surfaces
 * and the dimmer corona wash stay below — only the Sun, corona, and the
 * brightest stars bloom. Planets must NOT glow.
 */
const BLOOM_THRESHOLD = 0.85;

/** Bloom mip-chain blur radius. Pinned; not tier-tuned. */
const BLOOM_RADIUS = 0.4;

/**
 * Bloom internal resolution, as a fraction of the canvas (device-pixel)
 * size, per tier. UnrealBloomPass halves whatever it is given for mip 0.
 */
const BLOOM_RES_SCALE = { high: 0.5, medium: 0.35, low: 0.25 };

/** Bloom strength per tier. 0.55 is pinned at high; lower tiers are tuned. */
const BLOOM_STRENGTH = { high: 0.55, medium: 0.5, low: 0.45 };

/** Film grain amplitude per tier. 0.035 is pinned at high; lower tiers tuned. */
const GRAIN_AMOUNT = { high: 0.035, medium: 0.028, low: 0.022 };

/** Vignette strength. Pinned at high; uniform across tiers (mobile included). */
const VIGNETTE_AMOUNT = 0.28;

/**
 * MSAA sample counts for the composer's render targets, per tier. The
 * renderer's `antialias: true` only affects the default framebuffer; with
 * the composer in the path, scene MSAA lives here instead. Three clamps to
 * capabilities.maxSamples at framebuffer creation, so over-specifying is
 * safe.
 */
const MSAA_SAMPLES = { high: 4, medium: 2, low: 0 };

/**
 * Mobile profile caps MSAA at 2: device dpr is usually ≥ 2 there (jaggies
 * are already hidden) and mobile GPUs should stay cheap.
 */
const MOBILE_SAMPLE_CAP = 2;

// ---------------------------------------------------------------------------
// GLSL — grain + vignette pass
// ---------------------------------------------------------------------------

const GRAIN_VIGNETTE_SHADER = {
  name: 'GrainVignetteShader',
  uniforms: {
    tDiffuse: { value: null }, // the composer's read buffer (set by ShaderPass)
    time: { value: 0 },
    grainAmount: { value: GRAIN_AMOUNT.high },
    vignetteAmount: { value: VIGNETTE_AMOUNT },
  },
  vertexShader: `
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float grainAmount;
    uniform float vignetteAmount;
    varying vec2 vUv;

    float hash( vec2 p ) {
      return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
    }

    void main() {
      vec4 texel = texture2D( tDiffuse, vUv );

      // Vignette: radial darkening toward the corners (smoothstep edges
      // must ascend — invert instead of swapping them).
      float d = distance( vUv, vec2( 0.5 ) );
      float vignette = 1.0 - smoothstep( 0.25, 0.85, d );
      texel.rgb *= mix( 1.0, vignette, vignetteAmount );

      // Film grain: per-pixel hash noise, reseeded incommensurably each
      // frame. grainAmount = 0 (the mobile profile at any tier) leaves the
      // frame untouched.
      float grain = hash( gl_FragCoord.xy + vec2( fract( time ), fract( time * 0.731 ) ) * 61.0 );
      texel.rgb += ( grain - 0.5 ) * grainAmount;

      gl_FragColor = texel;
    }
  `,
};

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Build the composer chain around the scene root's renderer/scene/camera.
 *
 * `enabled` is false ONLY when composer construction throws (e.g. a
 * platform without HalfFloat render-target support): the returned stub's
 * methods are no-ops and main.js falls back to the plain renderer.render
 * path with exactly one console.warn.
 *
 * @param {{renderer: THREE.WebGLRenderer, scene: THREE.Scene,
 *          camera: THREE.Camera, tier: string, mobile: boolean}} opts
 *   `mobile` is the project's mobile-profile keying (texSet === 'mobile',
 *   same as the pixel-ratio cap): grainAmount is pinned to 0 there at any
 *   tier.
 * @returns {{enabled: boolean, render(dtSeconds: number): void,
 *            setTier(tier: string): void, setSize(width: number, height: number): void,
 *            dispose(): void}}
 */
export function createPostFX({ renderer, scene, camera, tier, mobile }) {
  const startTier = Object.hasOwn(BLOOM_RES_SCALE, tier) ? tier : 'high';
  const isMobile = mobile === true;

  let composer = null;
  let bloomPass = null;
  let grainPass = null;
  let outputPass = null;
  let currentTier = startTier;
  let currentSamples = samplesFor(startTier);
  let elapsed = 0;
  const canvasSize = new THREE.Vector2(); // reused on resize/tier paths — no per-frame allocation

  function samplesFor(t) {
    const samples = MSAA_SAMPLES[t];
    return isMobile ? Math.min(samples, MOBILE_SAMPLE_CAP) : samples;
  }

  /** Device-pixel render target with the given MSAA sample count. */
  function makeRenderTarget(samples) {
    renderer.getSize(canvasSize); // CSS pixels
    const pixelRatio = renderer.getPixelRatio();
    return new THREE.WebGLRenderTarget(
      Math.max(1, Math.round(canvasSize.x * pixelRatio)),
      Math.max(1, Math.round(canvasSize.y * pixelRatio)),
      { type: THREE.HalfFloatType, samples },
    );
  }

  try {
    composer = new EffectComposer(renderer, makeRenderTarget(currentSamples));
    // The RT we pass is device-sized, and the composer derives its internal
    // _width/_height from it — but the pass-size convention is CSS pixels,
    // so normalise immediately (dimensions match: no reallocation).
    renderer.getSize(canvasSize);
    composer.setSize(canvasSize.x, canvasSize.y);

    composer.addPass(new RenderPass(scene, camera));

    // The constructor resolution is a placeholder: addPass/our setSize
    // immediately overwrite it with the tier-scaled size below.
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(256, 256),
      BLOOM_STRENGTH[startTier],
      BLOOM_RADIUS,
      BLOOM_THRESHOLD,
    );
    composer.addPass(bloomPass);

    grainPass = new ShaderPass(GRAIN_VIGNETTE_SHADER);
    composer.addPass(grainPass);

    outputPass = new OutputPass();
    composer.addPass(outputPass);
  } catch {
    // Never throw at the caller: main.js keys the fallback (and the single
    // console.warn) off `enabled`.
    return {
      enabled: false,
      render() {},
      setTier() {},
      setSize() {},
      dispose() {},
    };
  }

  // --- tier / size application ----------------------------------------------

  function applyTierValues() {
    bloomPass.strength = BLOOM_STRENGTH[currentTier];
    // Mobile profile: grain off regardless of tier (pinned requirement).
    grainPass.uniforms.grainAmount.value = isMobile ? 0 : GRAIN_AMOUNT[currentTier];
  }

  function applyBloomResolution() {
    // Bloom runs at BLOOM_RES_SCALE × canvas size in device pixels — the
    // same effective size the composer hands its other passes.
    renderer.getSize(canvasSize); // CSS pixels
    const pixelRatio = renderer.getPixelRatio();
    const scale = BLOOM_RES_SCALE[currentTier];
    bloomPass.setSize(
      Math.max(2, Math.round(canvasSize.x * pixelRatio * scale)),
      Math.max(2, Math.round(canvasSize.y * pixelRatio * scale)),
    );
  }

  function setSize(width, height) {
    composer.setSize(width, height); // CSS pixels; the composer scales by its pixel ratio
    applyBloomResolution(); // bloom overrides the composer's full-size pass call with the tier scale
  }

  function setTier(nextTier) {
    if (!Object.hasOwn(BLOOM_RES_SCALE, nextTier)) return; // unknown tier: keep current settings
    currentTier = nextTier;
    applyTierValues();
    // The watchdog's onTier path updates the renderer pixel ratio right
    // before calling this; resync the composer (setPixelRatio re-runs
    // setSize across all passes), then re-apply the tier-scaled bloom size.
    composer.setPixelRatio(renderer.getPixelRatio());
    const samples = samplesFor(currentTier);
    if (samples !== currentSamples) {
      currentSamples = samples;
      // reset() disposes both old targets and installs the new one (its
      // clone preserves samples); the multisampled framebuffers rebuild
      // lazily on the next bind, reading the new sample counts.
      composer.reset(makeRenderTarget(samples));
    }
    applyBloomResolution();
  }

  // --- public surface ---------------------------------------------------------

  function render(dtSeconds) {
    elapsed += dtSeconds;
    grainPass.uniforms.time.value = elapsed;
    composer.render();
  }

  function dispose() {
    bloomPass.dispose();
    grainPass.dispose();
    outputPass.dispose();
    composer.dispose(); // render targets + internal copy pass
  }

  applyTierValues();
  applyBloomResolution(); // the composer constructor already sized the chain from renderer.getSize()

  return { enabled: true, render, setTier, setSize, dispose };
}
