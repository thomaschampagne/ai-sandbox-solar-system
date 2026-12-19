// Entry point. T1 scope: feature guard, placeholder scene, FPS + debug overlay.
const canvas = document.getElementById('scene');
const debugEl = document.getElementById('debug');

function hasWebGL2() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext(); // release the probe context right away
  return true;
}

if (!HTMLScriptElement.supports?.('importmap') || !hasWebGL2()) {
  // The "browser too old" card copy arrives in T10.
  const message = document.createElement('div');
  message.textContent = 'Solar System needs a recent browser with WebGL2 and import-map support.';
  message.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;padding:2rem;text-align:center;';
  document.body.appendChild(message);
} else {
  const THREE = await import('three');
  start(THREE);
}

function start(THREE) {
  const debugOn = new URLSearchParams(location.search).get('debug') === '1';
  if (debugOn) debugEl.hidden = false;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(innerWidth, innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 3000);
  camera.position.set(0, 0, 30);
  camera.lookAt(0, 0, 0);

  // Placeholder: gray sphere under one directional light (real bodies arrive in later tasks).
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshStandardMaterial({ color: 0x8a8a8a })));
  const light = new THREE.DirectionalLight(0xffffff, 3);
  light.position.set(5, 3, 4);
  scene.add(light);

  const state = { fps: 0, bodyCount: 0, tier: 'high', texSet: 'full', mode: 'free', focus: null, simDays: 0 };
  // ready resolves truthy: the smoke harness's waitForFunction predicate awaits
  // promise results (puppeteer ≥ 23), so a bare Promise.resolve() would read as falsy.
  window.solarSystem = { ready: Promise.resolve(true), getState: () => ({ ...state }) };

  // Render loop. FPS is an EMA of per-second frame rates, published ~1×/s.
  // The dt clamp is inline here; createSimClock replaces it in T4.
  let rafId = null;
  let lastTime = performance.now();
  let fps = 0;
  let seconds = 0;
  let frames = 0;

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(rawDt, 0.1);

    seconds += rawDt;
    frames += 1;
    if (seconds >= 1) {
      const inst = frames / seconds;
      fps = fps === 0 ? inst : fps + (inst - fps) * 0.5;
      seconds = 0;
      frames = 0;
      state.fps = Math.round(fps);
      if (debugOn) debugEl.textContent = `FPS: ${state.fps} | tier: high | tex: full | bodies: 0 | mode: free`;
    }

    renderer.render(scene, camera);
  }

  function pause() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function resume() {
    if (rafId === null) {
      lastTime = performance.now(); // the hidden interval must not become one giant frame
      rafId = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else resume();
  });

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  resume();
}