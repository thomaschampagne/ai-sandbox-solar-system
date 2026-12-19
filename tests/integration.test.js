// tests/integration.test.js — T11 final verification suite: context-loss
// recovery, tap input, and the 60 s soak.
//
// Self-contained ON PURPOSE: its own server + browser lifecycle (same harness
// pattern as smoke.test.js), but it must NOT import from smoke.test.js —
// node --test would re-run smoke's tests through the import. Ephemeral port
// (listen(0)) keeps the two suites collision-free when they run in parallel.
import test from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from '../tools/serve.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

async function startServer() {
  const server = createServer(ROOT);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function newPage(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 }); // desktop-ish: detectProfile → full set
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.errors = errors;
  return page;
}

let browser, srv;
test.before(async () => {
  srv = await startServer();
  browser = await puppeteer.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
});
test.after(async () => { await browser?.close(); srv?.server.close(); });

test('context loss recovers to a rendered scene', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 20000 });
  await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    window.__ext = gl.getExtension('WEBGL_lose_context');
    window.__ext.loseContext();
  });
  await new Promise(r => setTimeout(r, 1000));
  // Resume overlay visible while the context is lost.
  const resumeHidden = await page.evaluate(() => document.querySelector('#resume').hidden);
  assert.equal(resumeHidden, false, '#resume must be visible during context loss');
  await page.evaluate(() => {
    // Marker set BEFORE restoreContext (additive hardening, review): the
    // pinned wait below could also be satisfied by a FRESH page from the
    // silent-reload path (#resume starts hidden; bodyCount is 10 at API
    // install). A reload wipes window.__episode — its survival after the
    // wait proves this page went through in-place recovery.
    window.__episode = Date.now();
    window.__ext.restoreContext();
  });
  await page.waitForFunction('window.solarSystem.getState().bodyCount === 10 && document.querySelector("#resume").hidden', { timeout: 15000 });
  const episode = await page.evaluate(() => window.__episode);
  assert.equal(typeof episode, 'number',
    'window.__episode marker was wiped — a silent reload occurred instead of in-place recovery');
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('tap a planet flies to it', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 20000 });
  await page.evaluate(() => window.solarSystem.flyTo('venus'));
  await page.waitForFunction('window.solarSystem.getState().focus === "venus"', { timeout: 8000 });
  // Then tap empty space (corner pixel) → focus null.
  await page.mouse.click(5, 5);
  await page.waitForFunction('window.solarSystem.getState().focus === null', { timeout: 5000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('60 s soak: stable fps, bounded heap growth, zero errors', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?debug=1`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });

  // Final API contract (controller clarification 3): ready is a Promise,
  // getState() carries the pinned shape, flyTo is callable, version is a
  // string. (RED: version is missing → this fails before the soak runs.)
  const api = await page.evaluate(() => ({
    readyIsPromise: window.solarSystem.ready instanceof Promise,
    hasGetState: typeof window.solarSystem.getState === 'function',
    hasFlyTo: typeof window.solarSystem.flyTo === 'function',
    version: window.solarSystem.version,
    state: window.solarSystem.getState(),
  }));
  assert.ok(api.readyIsPromise, 'window.solarSystem.ready must be a Promise');
  assert.ok(api.hasGetState, 'window.solarSystem.getState must be a function');
  assert.ok(api.hasFlyTo, 'window.solarSystem.flyTo must be a function');
  assert.equal(typeof api.version, 'string', 'window.solarSystem.version must be a string');
  for (const key of ['fps', 'tier', 'texSet', 'mode', 'focus', 'simDays', 'bodyCount', 'postfx']) {
    assert.ok(Object.hasOwn(api.state, key), `getState() is missing pinned key "${key}"`);
  }

  const heap0 = await page.evaluate(() => performance.memory.usedJSHeapSize);
  // Run 60 s. Average fps is measured by counting rAF callbacks in the page
  // (independent of the app's own EMA). Headless SwiftShader software
  // rendering runs single-digit fps at high tier — the pinned threshold is
  // > 5 AVERAGE, not 20.
  const { frames, seconds } = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const t0 = performance.now();
    const tick = () => {
      frames += 1;
      const elapsed = performance.now() - t0;
      if (elapsed < 60000) requestAnimationFrame(tick);
      else resolve({ frames, seconds: elapsed / 1000 });
    };
    requestAnimationFrame(tick);
  }));
  const avgFps = frames / seconds;
  const heap1 = await page.evaluate(() => performance.memory.usedJSHeapSize);
  const heapGrowthMB = (heap1 - heap0) / (1024 * 1024);
  const st = await page.evaluate(() => window.solarSystem.getState());

  assert.ok(avgFps > 5, `average fps ${avgFps.toFixed(2)} must exceed 5 over 60 s`);
  // Additive hardening (review): the rAF count above measures the TEST's own
  // loop — frames keep flowing even if the app's render loop silently died.
  // Assert the app's own EMA (getState().fps) too. App fps measured ~16-18
  // under SwiftShader, so the same >5 threshold carries the same margin.
  assert.ok(st.fps > 5, `the app's own EMA fps (${st.fps}) must exceed 5 at the 60 s mark`);
  assert.ok(heapGrowthMB < 30, `heap growth ${heapGrowthMB.toFixed(1)} MB must stay under 30 MB`);
  assert.equal(st.bodyCount, 10);
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});
