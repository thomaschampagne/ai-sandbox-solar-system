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
test.after(async () => { await browser?.close(); srv?.server.close(); });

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

test('Escape takes over control mid-tour (spec: any input cancels, no snap)', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`); // default URL: the attract tour is playing
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  const st0 = await page.evaluate(() => window.solarSystem.getState());
  assert.ok(['intro', 'tour'].includes(st0.mode), st0.mode);
  await page.keyboard.press('Escape');
  await page.waitForFunction('window.solarSystem.getState().mode === "free"', { timeout: 5000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('loader hides, hint + credits visible', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForSelector('#loader:not([hidden])', { timeout: 10000 }).catch(() => {});
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await page.waitForFunction('document.querySelector("#loader")?.hidden === true', { timeout: 5000 });
  const credits = await page.$eval('#credits', el => el.textContent);
  assert.match(credits, /Solar System Scope/);
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('flyTo shows info card', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  await page.evaluate(() => window.solarSystem.flyTo('mars'));
  await page.waitForFunction('document.querySelector("#info-card")?.textContent.includes("Mars")', { timeout: 8000 });
  const rowCount = await page.$$eval('#info-card .card-rows dt', els => els.length);
  assert.ok(rowCount >= 8, `info card stat rows = ${rowCount}`);
  const overflowY = await page.$eval('#info-card', el => getComputedStyle(el).overflowY);
  assert.equal(overflowY, 'auto');
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('tap on the Sun flies to it', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`); // default URL: the tour plays
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  // The establishing shot holds the camera at [0, 55, 120] targeting the
  // origin (~4–12 s after boot), and the shot transition to the Sun keeps
  // the origin centered. 6 s inside that dwell, the screen-center ray passes
  // ≥ 4 units from every planet hit-sphere (all planets hug the ecliptic,
  // |y| ≤ ~2, while the ray is high until it reaches the origin) and can
  // only intersect the Sun's pick sphere.
  await new Promise(r => setTimeout(r, 6000));
  await page.mouse.click(640, 360); // travel 0 px, < 400 ms → tap
  await page.waitForFunction('window.solarSystem.getState().focus === "sun"', { timeout: 8000 });
  await page.waitForFunction('document.querySelector("#info-card")?.textContent.includes("Sun")', { timeout: 8000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('selector rail lists every body and row-click takes over', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  // Desktop: the rail is visible, the phone toggle is not.
  assert.equal(await page.$eval('#selector', el => getComputedStyle(el).display !== 'none'), true);
  const names = await page.$$eval('#selector .selector-name', els => els.map(el => el.textContent));
  assert.equal(names.length, 10);
  assert.equal(names[0], 'Sun');
  assert.equal(names[names.length - 1], 'Moon');
  assert.equal(await page.$eval('#selector-toggle', el => getComputedStyle(el).display), 'none');
  // Pointer-events discipline: #ui stays transparent; the selector is the
  // sole sanctioned exception (controller ruling 1).
  const pointerEvents = await page.evaluate(() => ({
    ui: getComputedStyle(document.querySelector('#ui')).pointerEvents,
    selector: getComputedStyle(document.querySelector('#selector')).pointerEvents,
  }));
  assert.equal(pointerEvents.ui, 'none');
  assert.equal(pointerEvents.selector, 'auto');
  // Mid-tour: the row click takes over the camera (flyTo leaves tour mode).
  await page.click('#selector [data-body="earth"]');
  await page.waitForFunction('window.solarSystem.getState().focus === "earth"', { timeout: 8000 });
  await page.waitForFunction('document.querySelector("#info-card")?.textContent.includes("Earth")', { timeout: 8000 });
  // The active class lands via the frame loop's change-gated sync — a race
  // if read immediately after the click.
  await page.waitForFunction('document.querySelector(\'[data-body="earth"]\').classList.contains("active")', { timeout: 5000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('phone: toggle opens the panel, rows select, Esc consumes first', async () => {
  const page = await newPage(browser);
  await page.setViewport({ width: 375, height: 667 }); // BEFORE goto: the profile reads the viewport
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  // Phone: the rail hides behind the toggle …
  assert.equal(await page.$eval('#selector', el => getComputedStyle(el).display), 'none');
  const toggle = await page.$eval('#selector-toggle', el => {
    const box = el.getBoundingClientRect();
    return { display: getComputedStyle(el).display, width: box.width, height: box.height };
  });
  assert.notEqual(toggle.display, 'none');
  // … whose box honours the ≥ 44 px tap-target pin (DESIGN.md).
  assert.ok(toggle.width >= 44 && toggle.height >= 44,
    `toggle box ${toggle.width}×${toggle.height} < 44×44`);
  // Toggle opens the panel.
  await page.click('#selector-toggle');
  assert.equal(await page.$eval('#selector', el => el.classList.contains('panel-open')), true);
  assert.equal(await page.$eval('#selector-toggle', el => el.getAttribute('aria-expanded')), 'true');
  // The first Esc consumes the open panel — the camera stays untouched.
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#selector', el => el.classList.contains('panel-open')), false);
  const st = await page.evaluate(() => window.solarSystem.getState());
  assert.ok(['intro', 'tour'].includes(st.mode), `mode = ${st.mode}`);
  // A row click closes the panel and takes over the camera.
  await page.click('#selector-toggle');
  await page.click('#selector [data-body="mars"]');
  assert.equal(await page.$eval('#selector', el => el.classList.contains('panel-open')), false);
  await page.waitForFunction('window.solarSystem.getState().focus === "mars"', { timeout: 8000 });
  await page.waitForFunction('document.querySelector("#info-card")?.textContent.includes("Mars")', { timeout: 8000 });
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('title card keeps 2–3 key-stat chips', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html`);
  await page.waitForFunction('window.solarSystem && window.solarSystem.ready', { timeout: 30000 });
  // the tour's first card shot (the Sun) arrives ~12–26 s in
  await page.waitForFunction("document.querySelector('#title-card')?.classList.contains('visible')", { timeout: 45000 });
  const chips = await page.$$eval('#title-card .chip', els => els.length);
  assert.ok(chips >= 2 && chips <= 3, `title-card chips = ${chips}`);
  const firstLabel = await page.$eval('#title-card .chip .chip-label', el => el.textContent);
  assert.equal(firstLabel, 'Diameter');
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  await page.close();
});

test('fallback card via ?fallback=1', async () => {
  const page = await newPage(browser);
  await page.goto(`${srv.origin}/index.html?fallback=1`);
  await page.waitForFunction('document.querySelector("#fallback") && !document.querySelector("#fallback").hidden', { timeout: 10000 });
  await page.close();
});

test('phone-ergonomics static assertions', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(css, /touch-action:\s*none/);
  assert.match(css, /100dvh/);
  assert.match(css, /clamp\(/);
  assert.match(html, /viewport-fit=cover/);
});

test('loader stacking pin: above selector chrome, below resume/fallback', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  // Resolved z-index of a selector's own rule; absent rule/declaration = auto,
  // which orders as 0 among positioned siblings (painted in DOM order).
  const zIndex = (selector) => {
    const m = new RegExp(`${selector}\\s*\\{[^}]*z-index:\\s*(-?\\d+)`).exec(css);
    return m ? Number(m[1]) : 0;
  };
  // Pinned paint order inside #ui (Task 3 fix round): #loader/#selector/
  // #selector-toggle/#resume/#fallback are all positioned siblings, so without
  // explicit z-indices they paint in DOM order — the selector chrome (appended
  // AFTER #loader by initUI) would cover the opaque loader for the whole
  // loading window. #loader therefore needs a POSITIVE z-index to win over the
  // z-auto siblings; resume/fallback can appear while the loader is still in
  // the stacking (hideLoader() holds it ~600 ms for the fade-out, and both
  // show paths — ?fallback/capability failure and pre-first-frame context loss
  // — call hideLoader/showResume together), so they must outrank the loader.
  assert.ok(zIndex('#loader') > 0,
    `#loader needs a positive z-index to paint above z-auto siblings (got ${zIndex('#loader')})`);
  assert.ok(zIndex('#resume') > zIndex('#loader'),
    `#resume must stack above #loader (got resume=${zIndex('#resume')}, loader=${zIndex('#loader')})`);
  assert.ok(zIndex('#fallback') > zIndex('#loader'),
    `#fallback must stack above #loader (got fallback=${zIndex('#fallback')}, loader=${zIndex('#loader')})`);
});
