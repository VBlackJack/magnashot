/*
 * Copyright 2026 Julien Bombled
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/*
 * Mode emblems in a real browser: they load on the Play hub cards, a missing image leaves
 * the emoji without moving anything, and the service worker serves them offline.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { startStaticServer } from './staticServer.js';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WAIT_MS = 15000;
const POLL_MS = 100;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const TABS = ['featured', 'arcade', 'duel'];

let server;
let browser;

before(async () => {
  server = await startStaticServer(REPO_ROOT);
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function openHub(page) {
  // The buttons are painted before the game is up, and a tap made then is lost. This attribute
  // is written once the listeners are bound.
  await page.locator('#btn-contrast[aria-pressed]').waitFor({ state: 'attached', timeout: WAIT_MS });
  await page.locator('#btn-quick-play, #btn-menu').filter({ visible: true }).first().click();
  if (!(await page.locator('#modal-play').isVisible())) {
    await page.locator('#btn-play').click();
  }
  await page.locator('#modal-play').waitFor({ state: 'visible', timeout: WAIT_MS });
}

/** Scrolls every frame of the open tab into view, so lazy images load, and reports them. */
async function readTab(page, tab) {
  await page.locator(`#tab-play-${tab}`).click();
  const frames = page.locator('#modal-play [data-art-mode]').filter({ visible: true });
  const count = await frames.count();
  for (let index = 0; index < count; index++) {
    await frames.nth(index).scrollIntoViewIfNeeded();
  }
  return frames;
}

/** Sizes of the cards of the open tab. */
const cardSizes = (page) =>
  page.locator('#modal-play .arcade-mode-card').filter({ visible: true }).evaluateAll((cards) =>
    cards.map((card) => `${card.id} ${card.offsetWidth}x${card.offsetHeight}`)
  );

async function openPage(options) {
  const context = await browser.newContext({ ...PHONE, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  return { context, page };
}

test('the hub shows emblems, and blocked images leave the emoji in the same room', async () => {
  const sizes = {};
  for (const blocked of [false, true]) {
    const { context, page } = await openPage({ serviceWorkers: 'block' });
    try {
      if (blocked) {
        await context.route('**/art/**', (route) => route.abort());
      }
      await page.goto(server.origin, { waitUntil: 'networkidle' });
      await openHub(page);
      sizes[blocked] = [];
      for (const tab of TABS) {
        const frames = await readTab(page, tab);
        const expected = blocked ? 0 : await frames.count();
        await page.waitForFunction(
          ([wanted, isBlocked]) => {
            const visible = [...document.querySelectorAll('#modal-play [data-art-mode]')].filter((el) => el.offsetParent);
            const loaded = visible.filter((el) => el.classList.contains('has-emblem')).length;
            const images = visible.filter((el) => el.querySelector('img')).length;
            return loaded === wanted && (!isBlocked || images === 0);
          },
          [expected, blocked],
          { timeout: WAIT_MS }
        );
        const emoji = await frames.locator('.mode-emblem-fallback').evaluateAll((spans) =>
          spans.map((span) => getComputedStyle(span).visibility)
        );
        assert.ok(emoji.length > 0);
        assert.deepEqual([...new Set(emoji)], [blocked ? 'visible' : 'hidden'], tab);
        sizes[blocked].push(...(await cardSizes(page)));
      }
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(sizes[true], sizes[false]);
});

/**
 * Waits until the art cache holds every declared image. Polled from here: a page function
 * that returns a promise would satisfy waitForFunction at once.
 */
async function waitForArtCache(page) {
  const readState = () =>
    page.evaluate(async () => {
      const config = await (await fetch('configs/game.json')).json();
      const wanted = [config.art.modes, config.art.worlds, config.art.themes, config.art.ranks].flatMap(Object.values).length;
      const name = (await caches.keys()).find((key) => key.startsWith('magnashot-art-'));
      const cached = name ? (await (await caches.open(name)).keys()).length : 0;
      return { wanted, cached, controlled: Boolean(navigator.serviceWorker.controller) };
    });
  const deadline = Date.now() + WAIT_MS;
  let state = await readState();
  while (!(state.controlled && state.cached === state.wanted) && Date.now() < deadline) {
    await page.waitForTimeout(POLL_MS);
    state = await readState();
  }
  assert.deepEqual(state, { wanted: state.wanted, cached: state.wanted, controlled: true });
}

test('the service worker serves the emblems offline', async () => {
  const { context, page } = await openPage({ serviceWorkers: 'allow' });
  try {
    await page.goto(server.origin, { waitUntil: 'networkidle' });
    await waitForArtCache(page);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openHub(page);
    await readTab(page, 'arcade');
    await page.locator('#btn-endless .has-emblem').waitFor({ timeout: WAIT_MS });
  } finally {
    await context.close();
  }
});

/** Highest relative luminance allowed to 95% of the play area of a painted board. */
const MAX_PLAY_AREA_LUMINANCE = 0.03;
/** Least contrast of every sphere colour against that 95th percentile (WCAG ratio). */
const MIN_SPHERE_CONTRAST = 3;
const MEASURED_PERCENTILE = 0.95;
const CONTRAST_OFFSET = 0.05;

/** Builds the static layer of every world and theme in the page and measures the play area. */
const measureBackdrops = async ({ percentile, waitMs, pollMs }) => {
  const { Renderer } = await import('/src/game/Renderer.js');
  const read = async (name) => (await fetch(`/configs/${name}.json`)).json();
  const [game, balls, obstacles, modes] = await Promise.all(['game', 'balls', 'obstacles', 'modes'].map(read));
  const linear = (channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const canvas = document.createElement('canvas');
  // The size of a real board: without one the layer measured is the 300x150 default.
  canvas.style.width = `${game.canvas.logicalWidth}px`;
  canvas.style.height = `${game.canvas.logicalHeight}px`;
  document.body.append(canvas);
  const modeOfWorld = Object.fromEntries(Object.entries(game.art.modeWorlds).map(([mode, world]) => [world, mode]));
  const cases = [
    ...Object.keys(game.art.worlds).map((world) => ({ name: world, theme: 'world', mode: modeOfWorld[world] })),
    ...Object.keys(game.art.themes).map((theme) => ({ name: theme, theme, mode: 'flux' }))
  ];
  const measured = [];
  for (const { name, theme, mode } of cases) {
    const renderer = new Renderer(canvas, game, balls, obstacles, { modesConfig: modes });
    renderer.setArenaTheme(theme);
    renderer.syncBackdrop({ mode });
    renderer.requestBackdrop();
    const deadline = Date.now() + waitMs;
    while (!renderer.readyBackdrop() && Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, pollMs));
    }
    renderer.buildStaticLayer();
    const size = [renderer.staticLayer.width, renderer.staticLayer.height].join('x');
    // Where spheres sit: inside the walls, above the danger line.
    const margin = game.canvas.wallMargin;
    const { data } = renderer.staticLayer.getContext('2d').getImageData(
      margin * renderer.scaleX,
      margin * renderer.scaleY,
      (renderer.logicalWidth - 2 * margin) * renderer.scaleX,
      (renderer.logicalHeight - game.canvas.dangerLineBottomOffset - margin) * renderer.scaleY
    );
    const values = [];
    for (let i = 0; i < data.length; i += 4) {
      values.push(luminance(data[i], data[i + 1], data[i + 2]));
    }
    values.sort((a, b) => a - b);
    measured.push({ name, size, painted: Boolean(renderer.readyBackdrop()), value: values[Math.floor(values.length * percentile)] });
    renderer.dispose();
  }
  const spheres = balls.standardColors.map(({ id, fill }) => ({
    id,
    value: luminance(...[1, 3, 5].map((start) => parseInt(fill.slice(start, start + 2), 16)))
  }));
  return { measured, spheres };
};

test('every painted board stays dark enough for every sphere colour', async () => {
  const { context, page } = await openPage({ serviceWorkers: 'block' });
  try {
    await page.goto(`${server.origin}/manifest.webmanifest`);
    const { measured, spheres } = await page.evaluate(measureBackdrops, {
      percentile: MEASURED_PERCENTILE,
      waitMs: WAIT_MS,
      pollMs: POLL_MS
    });
    assert.equal(measured.length, 10);
    for (const { name, size, painted, value } of measured) {
      assert.equal(size, '470x820', name);
      assert.ok(painted, `${name} was not painted`);
      assert.ok(value <= MAX_PLAY_AREA_LUMINANCE, `${name}: ${value}`);
      for (const sphere of spheres) {
        const contrast = (sphere.value + CONTRAST_OFFSET) / (value + CONTRAST_OFFSET);
        assert.ok(contrast >= MIN_SPHERE_CONTRAST, `${sphere.id} on ${name}: ${contrast}`);
      }
    }
  } finally {
    await context.close();
  }
});

/** A player with a two digit rank, so the medallion shows its widest number. */
const VETERAN_SAVE = {
  magnashot_v1_unlocked_level: '225',
  magnashot_v1_level_stats: JSON.stringify(
    Object.fromEntries(Array.from({ length: 224 }, (_, i) => [i + 1, { stars: 2, bestScore: 4000 }]))
  )
};

test('the menu medallion is illustrated, and drawn when blocked or in high contrast', async () => {
  for (const blocked of [false, true]) {
    const { context, page } = await openPage({ serviceWorkers: 'block' });
    try {
      if (blocked) {
        await context.route('**/art/ranks/**', (route) => route.abort());
      }
      await page.goto(`${server.origin}/manifest.webmanifest`);
      await page.evaluate((save) => Object.entries(save).forEach(([key, value]) => localStorage.setItem(key, value)), VETERAN_SAVE);
      await page.goto(server.origin, { waitUntil: 'networkidle' });
      await page.locator('#btn-menu').click();
      const badge = page.locator('#drawer .rank-badge, .rank-badge').filter({ visible: true }).first();
      await badge.waitFor({ timeout: WAIT_MS });
      const read = () =>
        badge.evaluate((el) => ({
          picture: getComputedStyle(el).backgroundImage.includes('art/ranks/'),
          number: el.textContent,
          fits: el.scrollWidth <= el.clientWidth
        }));
      if (!blocked) {
        await page.locator('.rank-badge[data-has-art]').first().waitFor({ state: 'attached', timeout: WAIT_MS });
      }
      const shown = await read();
      assert.equal(shown.picture, !blocked);
      assert.ok(shown.number.length === 2 && shown.fits, shown.number);
      await page.evaluate(() => document.documentElement.classList.add('high-contrast'));
      assert.equal((await read()).picture, false);
    } finally {
      await context.close();
    }
  }
});

test('the previous config, without art, still boots, introduces the level and opens the map', async () => {
  const config = JSON.parse(await readFile(join(REPO_ROOT, 'configs/game.json'), 'utf8'));
  delete config.art;
  const { context, page } = await openPage({ serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  try {
    await page.route('**/configs/game.json*', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(config) })
    );
    await page.goto(server.origin, { waitUntil: 'networkidle' });
    await openHub(page);
    await page.locator('#btn-campaign-map').click();
    await page.locator('#levels-chapter-progress').filter({ hasText: /\d/ }).waitFor({ timeout: WAIT_MS });
    assert.equal(await page.locator('#bootstrap-error').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

/** Linux and Android fonts are wider than the Windows ones; see interfaceLayout.test.js. */
const WIDE_FONT_CSS = '* { font-family: Verdana, "DejaVu Sans", sans-serif !important; }';

/** Through the CSSOM: the page's policy refuses an injected style element. */
const useWideFont = (page) =>
  page.evaluate((rule) => {
    const sheet = document.styleSheets[document.styleSheets.length - 1];
    sheet.insertRule(rule, sheet.cssRules.length);
  }, WIDE_FONT_CSS);

for (const [fontName, isWide] of [['system font', false], ['wide font', true]]) {
  test(`on a landscape phone the emblems cut no French mode description (${fontName})`, async () => {
    const { context, page } = await openPage({ viewport: { width: 844, height: 390 }, locale: 'fr-FR', serviceWorkers: 'block' });
    try {
      await page.addInitScript((save) => {
        for (const [key, value] of Object.entries(save)) localStorage.setItem(key, value);
      }, VETERAN_SAVE);
      await page.goto(server.origin, { waitUntil: 'networkidle' });
      if (isWide) {
        await useWideFont(page);
      }
      await openHub(page);
      await page.locator('#tab-play-arcade').click();
      const descriptions = page.locator('#modal-play .arcade-mode-card .arcade-card-desc').filter({ visible: true });
      await descriptions.first().waitFor({ timeout: WAIT_MS });
      const cut = await descriptions.evaluateAll((elements) =>
        elements.filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.closest('.arcade-mode-card').id)
      );
      assert.deepEqual(cut, []);
      const [first, second] = await page
        .locator('#modal-play .play-hub-arcade .arcade-mode-card')
        .filter({ visible: true })
        .evaluateAll((cards) => cards.slice(0, 2).map((card) => card.getBoundingClientRect().toJSON()));
      assert.equal(first.top, second.top);
      assert.equal(first.height, second.height);
      // The header leaves less than a card: the row must start on screen, title included.
      const title = await page.locator('#modal-play .play-hub-arcade .arcade-card-title').filter({ visible: true }).first().boundingBox();
      assert.ok(title.y + title.height <= 390, `first title ends at ${title.y + title.height}`);
    } finally {
      await context.close();
    }
  });
}
