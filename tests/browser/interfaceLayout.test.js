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
 * Portrait phone layout: the HUD bar keeps one height for a whole run (a badge or a long score
 * must never resize the board and move the danger line), the swap cue follows the launcher, the
 * Workshop shows all its tabs and the victory stars have their own row.
 */

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { startStaticServer } from './staticServer.js';

const loadJson = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const GAME_CONFIG = loadJson('configs/game.json');
const FLUX_CONFIG = loadJson('configs/flux.json');
const LOCALES = Object.freeze({ en: loadJson('locales/en.json'), fr: loadJson('locales/fr.json') });
const storageKey = (name) => `${GAME_CONFIG.storage.prefix}${GAME_CONFIG.storage.keys[name]}`;
const APP_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WAIT_TIMEOUT_MS = 20000;
const PHONES = Object.freeze([
  { width: 390, height: 844 },
  { width: 360, height: 640 }
]);
const TOUCH_TARGET_PX = 44;
const TOLERANCE_PX = 1;
const LONG_SCORE = 1234567;

/** A player far enough to open every mode, with records so the best-run marker shows. */
const PLAYER_SAVE = Object.freeze({
  [storageKey('schemaVersion')]: '9',
  [storageKey('unlockedLevel')]: '25',
  [storageKey('coins')]: '740',
  [storageKey('fluxBestStage')]: '12',
  [storageKey('fluxHighScore')]: '15400'
});

const MODES = Object.freeze(['campaign', 'flux', 'pinball', 'convoy', 'daily']);

let server;
let browser;

before(async () => {
  server = await startStaticServer(APP_ROOT);
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function openPhone(viewport, language) {
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_TIMEOUT_MS);
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      window.localStorage.setItem(key, value);
    }
  }, { ...PLAYER_SAVE, [storageKey('language')]: language });
  await page.goto(server.origin);
  await page.evaluate(async () => {
    const { GameEngine } = await import('/src/game/GameEngine.js');
    const original = GameEngine.prototype.getTimeScale;
    GameEngine.prototype.getTimeScale = function capture(...args) {
      window.__engine = this;
      return original.apply(this, args);
    };
  });
  await page.waitForFunction(() => Boolean(window.__engine));
  return { context, page, errors };
}

/** Two frames: the resize observer of the stage has run. */
const settle = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))));

async function startMode(page, mode) {
  await page.evaluate((id) => {
    const engine = window.__engine;
    const starts = {
      campaign: () => engine.startCampaignLevel(2),
      flux: () => engine.startFluxRun('hud-height'),
      pinball: () => engine.startPinballMode(),
      convoy: () => engine.startConvoyMode(),
      daily: () => engine.startDailyChallenge()
    };
    starts[id]();
    engine.notifyUI();
  }, mode);
  await page.waitForFunction(() => window.__engine.state === 'playing');
  await settle(page);
}

const measure = (page) =>
  page.evaluate(() => {
    const engine = window.__engine;
    const bar = document.querySelector('.hud-bar');
    const rect = (selector) => {
      const el = document.querySelector(selector);
      return el.checkVisibility() ? el.getBoundingClientRect() : null;
    };
    return {
      barHeight: bar.getBoundingClientRect().height,
      logicalHeight: engine.gameConfig.canvas.logicalHeight,
      dangerLineY: engine.gameConfig.canvas.dangerLineY,
      barOverflow: bar.scrollWidth - bar.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      buttons: ['#btn-menu', '#btn-hint-replay', '#btn-fullscreen-hud'].map(rect).filter(Boolean)
        .map((r) => ({ width: r.width, height: r.height, top: r.top, left: r.left, right: r.right })),
      boxes: [...bar.querySelectorAll('.hud-stat-score, .hud-stat-shots')].map((el) => ({
        height: el.getBoundingClientRect().height,
        spill: Math.max(...[el, ...el.children].map((child) => (child.checkVisibility() ? child.scrollWidth - child.clientWidth : 0)))
      }))
    };
  });

function assertSameBoard(start, now, label) {
  assert.equal(now.barHeight, start.barHeight, `${label}: the HUD bar height changed`);
  assert.equal(now.logicalHeight, start.logicalHeight, `${label}: the board height changed`);
  assert.equal(now.dangerLineY, start.dangerLineY, `${label}: the danger line moved`);
  assert.ok(now.barOverflow <= TOLERANCE_PX, `${label}: the HUD bar overflows by ${now.barOverflow}px`);
  assert.ok(now.pageOverflow <= TOLERANCE_PX, `${label}: the page scrolls sideways`);
  for (const button of now.buttons) {
    assert.ok(button.width >= TOUCH_TARGET_PX && button.height >= TOUCH_TARGET_PX, `${label}: a HUD button is under 44px`);
    assert.equal(button.top, now.buttons[0].top, `${label}: the buttons left the first line`);
  }
  for (const box of now.boxes) {
    assert.ok(box.height <= TOUCH_TARGET_PX + TOLERANCE_PX, `${label}: a stat box is ${box.height}px tall`);
    assert.ok(box.spill <= TOLERANCE_PX, `${label}: a stat text is clipped`);
  }
}

/** A long score and every state that raises a badge the mode can show. */
async function driveBadges(page) {
  await page.evaluate(({ score, perkIds }) => {
    const engine = window.__engine;
    engine.addScore(score);
    engine.combo = 12;
    engine.freezeTurnsRemaining = 3;
    engine.storageManager.hasQuotaExceeded = () => true;
    if (engine.fluxPerks) {
      for (const id of perkIds) {
        engine.fluxPerks[id] = 2;
      }
    }
    engine.notifyUI();
  }, { score: LONG_SCORE, perkIds: FLUX_CONFIG.perks.order });
  await settle(page);
}

/** Shows every badge of the strip at once with a long text, whatever the mode. */
async function forceAllBadges(page, text) {
  await page.evaluate((label) => {
    for (const badge of document.querySelectorAll('.hud-badges-row > .hud-badge')) {
      badge.textContent = label;
      badge.classList.remove('hidden');
    }
    document.querySelector('#btn-hint-replay').classList.remove('hidden');
  }, text);
  await settle(page);
}

for (const viewport of PHONES) {
  for (const language of ['fr', 'en']) {
    test(`${viewport.width}x${viewport.height} ${language}: scores, badges and labels never move the danger line`, async () => {
      const { context, page, errors } = await openPhone(viewport, language);
      try {
        for (const mode of MODES) {
          await startMode(page, mode);
          const start = await measure(page);
          assertSameBoard(start, start, `${mode} start`);
          await driveBadges(page);
          assertSameBoard(start, await measure(page), `${mode} driven`);
          await forceAllBadges(page, LOCALES[language].hud.stats.quotaWarning.aria);
          assertSameBoard(start, await measure(page), `${mode} all badges`);
          const stats = LOCALES[language].hud.stats;
          for (const label of [...Object.values(stats.shots), stats.sag.label, stats.time.label]) {
            await page.evaluate((words) => {
              document.querySelector('#hud-shots-label').textContent = words;
              document.querySelector('#hud-shots-value').textContent = '12/12';
              // One gauge at a time, as in play: the pressure gauge where the mode has one, else the Sag one.
              if (document.querySelector('#hud-pressure-meter').classList.contains('hidden')) {
                document.querySelector('#hud-sag-meter').classList.remove('hidden');
              }
            }, label);
            await settle(page);
            assertSameBoard(start, await measure(page), `${mode} label ${label}`);
          }
          await page.evaluate(() => {
            window.__engine.storageManager.hasQuotaExceeded = () => false;
          });
        }
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }

  test(`${viewport.width}x${viewport.height}: the badge strip swipes to its last badge`, async () => {
    const { context, page } = await openPhone(viewport, 'fr');
    try {
      await startMode(page, 'flux');
      await forceAllBadges(page, LOCALES.fr.hud.stats.quotaWarning.badge);
      const reach = await page.evaluate(() => {
        const row = document.querySelector('.hud-badges-row');
        const badges = [...row.querySelectorAll(':scope > .hud-badge:not(.hidden)')];
        return badges.map((badge) => {
          badge.scrollIntoView({ inline: 'center', block: 'nearest' });
          const r = badge.getBoundingClientRect();
          return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === badge;
        });
      });
      assert.ok(reach.length > 3);
      assert.ok(reach.every(Boolean), `every badge can be brought into view: ${reach}`);
    } finally {
      await context.close();
    }
  });

  test(`${viewport.width}x${viewport.height}: the swap cue sits between the launcher and the next sphere`, async () => {
    const { context, page } = await openPhone(viewport, 'fr');
    try {
      for (const mode of ['flux', 'pinball']) {
        await startMode(page, mode);
        const gap = await page.evaluate(() => {
          const engine = window.__engine;
          const spec = engine.getLauncherSpec();
          const { logicalWidth, logicalHeight } = engine.gameConfig.canvas;
          const board = document.querySelector('#game-canvas').getBoundingClientRect();
          const cue = document.querySelector('.canvas-swap-cue').getBoundingClientRect();
          const x = board.left + ((spec.x + spec.nextOffsetX / 2) / logicalWidth) * board.width;
          const y = board.top + ((spec.y + spec.nextOffsetY / 2) / logicalHeight) * board.height;
          return Math.hypot(cue.left + cue.width / 2 - x, cue.top + cue.height / 2 - y);
        });
        assert.ok(gap <= TOUCH_TARGET_PX / 8, `${mode}: the cue is ${gap}px away`);
        assert.equal(await page.locator('.canvas-swap-cue').isVisible(), true, mode);
      }
      // The Convoy's next sphere overlaps its turret: there is no gap to mark.
      await startMode(page, 'convoy');
      assert.equal(await page.locator('.canvas-swap-cue').isVisible(), false);
    } finally {
      await context.close();
    }
  });

  test(`${viewport.width}x${viewport.height}: all five Workshop tabs are visible and cosmetics are bought, not upgraded`, async () => {
    const { context, page, errors } = await openPhone(viewport, 'fr');
    try {
      await page.click('#btn-menu');
      await page.click('#btn-shop');
      await page.click('#tab-shop-styles');
      const tabs = await page.evaluate(() => {
        const card = document.querySelector('#modal-shop .modal-card').getBoundingClientRect();
        return [...document.querySelectorAll('#modal-shop .modal-tab')].map((tab) => {
          const r = tab.getBoundingClientRect();
          return { inside: r.left >= card.left && r.right <= card.right, height: r.height };
        });
      });
      assert.equal(tabs.length, 5);
      for (const tab of tabs) {
        assert.ok(tab.inside, 'a tab is cut off');
        assert.ok(tab.height >= TOUCH_TARGET_PX);
      }
      const buy = LOCALES.fr.modals.shop.card.buyCosmetic.split('(')[0];
      const labels = await page.locator('#shop-styles-grid button.style-action-btn[data-style-id]').allTextContents();
      assert.ok(labels.some((label) => label.startsWith(buy)), labels.join(', '));
      assert.ok(!labels.some((label) => label.startsWith(LOCALES.fr.modals.shop.card.buy.split('(')[0])));
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${viewport.width}x${viewport.height}: the victory stars have a large row of their own`, async () => {
    const { context, page } = await openPhone(viewport, 'fr');
    try {
      await startMode(page, 'campaign');
      await page.evaluate(() => {
        const engine = window.__engine;
        engine.addScore(6200);
        engine.physicsWorld.balls.length = 0;
        engine.physicsWorld.ballMap.clear();
        engine.evaluateRoundEnd();
      });
      await page.waitForSelector('#modal-victory:not(.hidden)');
      const layout = await page.evaluate(() => {
        const row = document.querySelector('.victory-stars-row');
        const label = document.querySelector('.victory-stars-label');
        return {
          rowBottom: row.getBoundingClientRect().bottom,
          rowLines: row.getClientRects().length,
          labelTop: label.getBoundingClientRect().top,
          rowSize: Number.parseFloat(getComputedStyle(row).fontSize),
          labelSize: Number.parseFloat(getComputedStyle(label).fontSize)
        };
      });
      assert.equal(layout.rowLines, 1);
      assert.ok(layout.labelTop >= layout.rowBottom - TOLERANCE_PX, 'the label sits below the stars');
      assert.ok(layout.rowSize >= 2 * layout.labelSize, 'the stars are much larger than the label');
    } finally {
      await context.close();
    }
  });
}
