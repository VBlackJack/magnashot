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
