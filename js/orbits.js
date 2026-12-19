/**
 * js/orbits.js — orbit lines + DOM labels.
 *
 * One LineLoop per planet from sim.js's orbitLinePoints (so the lines can
 * never drift from the bodies), faded by camera distance to that body, plus
 * <div class="orbit-label"> elements in labelRoot positioned by projecting
 * each body's world position. Label visibility: showLabels AND camera
 * distance < 60 AND in front of the camera.
 *
 * Browser-only module; top level is DOM-free (elements are created inside
 * createOrbitLines).
 */

import * as THREE from 'three';
import { BODIES, PLANET_ORDER } from './data.js';
import { orbitLinePoints } from './sim.js';

const LINE_COLOR = 0x8899bb;
const LINE_OPACITY = 0.18;
const LINE_SEGMENTS = 256;
const LABEL_DISTANCE = 60; // labels appear inside this camera distance (brief)
const FADE_NEAR = 25;      // line opacity ramps 0 → full between…
const FADE_FAR = 70;       // …these camera distances to that body

/** Bodies that get a DOM label: the 8 planets plus the Moon. */
const LABELLED_BODIES = [...PLANET_ORDER, 'moon'];

/**
 * @param {{scene: THREE.Scene, labelRoot: HTMLElement,
 *          bodies: {getPosition(name: string, out: THREE.Vector3): THREE.Vector3}}} opts
 *   `bodies` is the createBodies result (its getPosition resolves live
 *   world positions — planets, moon, and 'sun').
 * @returns {{update(camera: THREE.Camera, simDays: number, showLabels: boolean): void}}
 */
export function createOrbitLines({ scene, labelRoot, bodies }) {
  // --- orbit lines ---------------------------------------------------------
  const lines = [];
  for (const name of PLANET_ORDER) {
    const points = orbitLinePoints(BODIES[name], LINE_SEGMENTS);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
    const material = new THREE.LineBasicMaterial({
      color: LINE_COLOR,
      transparent: true,
      opacity: LINE_OPACITY,
      depthWrite: false,
    });
    const line = new THREE.LineLoop(geometry, material); // orbitLinePoints is an open loop
    line.name = `orbit-line-${name}`;
    scene.add(line);
    lines.push({ name, line, material });
  }

  // --- DOM labels ------------------------------------------------------------
  const labels = [];
  for (const name of LABELLED_BODIES) {
    const el = document.createElement('div');
    el.className = 'orbit-label';
    el.textContent = BODIES[name].displayName;
    el.dataset.bodyName = name; // T11's hover brightening keys off this
    el.style.display = 'none';  // hidden until the first update shows it
    labelRoot.appendChild(el);
    labels.push({ name, el, shown: false, x: -1, y: -1 });
  }

  // --- per-frame update ------------------------------------------------------
  const worldScratch = new THREE.Vector3();
  const viewScratch = new THREE.Vector3();

  /**
   * @param {THREE.Camera} camera
   * @param {number} simDays — accepted for interface stability (T9's
   *   signature); the orbit geometry is static, so proximity uses live body
   *   positions instead.
   * @param {boolean} showLabels — T7 passes true; T9 passes mode === 'free'.
   */
  function update(camera, simDays, showLabels) {
    // Recompose the camera matrices before projecting: matrixWorldInverse is
    // otherwise one frame stale (recomposed during render()), which lags the
    // labels behind fast camera moves (T9 disclosure: cross-task one-liner).
    camera.updateMatrixWorld();
    const camPos = camera.position;

    for (const entry of lines) {
      bodies.getPosition(entry.name, worldScratch);
      const dist = camPos.distanceTo(worldScratch);
      // Fade with camera distance to that body: full 0.18 opacity in wide
      // shots, fading out on close approaches so close-ups stay clean (the
      // label takes over inside LABEL_DISTANCE).
      const fade = Math.min(Math.max((dist - FADE_NEAR) / (FADE_FAR - FADE_NEAR), 0), 1);
      const opacity = LINE_OPACITY * fade;
      if (entry.material.opacity !== opacity) entry.material.opacity = opacity;
      entry.line.visible = opacity > 0.004; // skip the draw call when fully faded
    }

    const width = window.innerWidth;
    const height = window.innerHeight;
    for (const label of labels) {
      let show = showLabels;
      if (show) {
        bodies.getPosition(label.name, worldScratch);
        show = camPos.distanceTo(worldScratch) < LABEL_DISTANCE;
        if (show) {
          // Three's cameras look down −Z: view-space z ≥ 0 is behind.
          viewScratch.copy(worldScratch).applyMatrix4(camera.matrixWorldInverse);
          show = viewScratch.z < 0;
        }
      }
      if (show !== label.shown) {
        label.shown = show;
        label.el.style.display = show ? '' : 'none';
      }
      if (!show) continue;
      worldScratch.project(camera); // → NDC
      const x = (worldScratch.x * 0.5 + 0.5) * width;
      const y = (0.5 - worldScratch.y * 0.5) * height;
      // Only touch the DOM when the label actually moved (style writes are
      // the one unavoidable per-visible-frame cost; keep them rare).
      if (Math.abs(x - label.x) > 0.5 || Math.abs(y - label.y) > 0.5) {
        label.x = x;
        label.y = y;
        label.el.style.left = `${x.toFixed(1)}px`;
        label.el.style.top = `${y.toFixed(1)}px`;
      }
    }
  }

  return { update };
}
