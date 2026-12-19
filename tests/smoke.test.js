import test from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from '../tools/serve.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

export async function startServer() {
  const server = createServer(ROOT);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

export async function newPage(browser) {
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
test.after(async () => { await browser.close(); srv.server.close(); });

test('page loads, renders non-blank frame, zero errors, debug overlay works', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?debug=1`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 20000 });
  await page.waitForFunction('window.solarSystem.getState().fps > 0', { timeout: 10000 });
  const shot = await page.screenshot();
  assert.ok(shot.length > 8000, `frame looks blank (${shot.length} bytes; blank baseline ≈ 4.3 KB)`);
  const overlay = await page.$eval('#debug', el => el.textContent);
  assert.match(overlay, /FPS/);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('real scene: sun + sky render, mobile set override works', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await new Promise(r => setTimeout(r, 2000));
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.equal(st.bodyCount, 10); // T7: sun + 8 planets + moon
  assert.equal(st.texSet, 'full');
  assert.ok(page.errors.length === 0, page.errors.join('\n'));
  await page.close();

  const page2 = await newPage(browser);
  await page2.goto(`${srv.origin}/index.html?tex=mobile`);
  await page2.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st2 = await page2.evaluate(() => window.solarSystem.getState());
  assert.equal(st2.texSet, 'mobile');
  assert.equal(page2.errors.length, 0, page2.errors.join('\n'));
  await page2.close();
});

test('all bodies render', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await page.waitForFunction('window.solarSystem.getState().bodyCount === 10', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('failed texture falls back without errors', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?texfail=earth_daymap`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await new Promise(r => setTimeout(r, 1500));
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.equal(st.bodyCount, 10);
  assert.equal(page.errors.length, 0, page.errors.join('\n')); // fallback warns, never errors
  await page.close();
});

test('low quality override renders without errors', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?quality=low`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.equal(st.tier, 'low');
  assert.equal(st.postfx, true);
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('intro tour runs and input takes over', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?idle=1`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st0 = await page.evaluate(() => window.solarSystem.getState());
  assert.ok(['intro', 'tour'].includes(st0.mode), st0.mode);
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(700, 380);
  await page.mouse.up();
  await page.waitForFunction('window.solarSystem.getState().mode === "free"', { timeout: 5000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});