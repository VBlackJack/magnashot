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
  { width: 360, height: 640 },
  { width: 320, height: 568 },
  { width: 288, height: 640 }
]);
const TOUCH_TARGET_PX = 44;
const HUD_TOP_GAP_PX = 4;
const TOLERANCE_PX = 1;
const LONG_SCORE = 1234567;
/** Bound on the half-width drags that take the badge strip to its end (about five are needed). */
const MAX_SWIPES = 16;
const DRAG_STEPS = 12;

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

async function openPhone(viewport, language, { initScript = null } = {}) {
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
  if (initScript) {
    await page.addInitScript(initScript);
  }
  await page.goto(server.origin);
  await captureEngine(page);
  return { context, page, errors };
}

/** Exposes the running engine as window.__engine; call it again after a reload. */
async function captureEngine(page) {
  await page.evaluate(async () => {
    const { GameEngine } = await import('/src/game/GameEngine.js');
    const original = GameEngine.prototype.getTimeScale;
    GameEngine.prototype.getTimeScale = function capture(...args) {
      window.__engine = this;
      return original.apply(this, args);
    };
  });
  await page.waitForFunction(() => Boolean(window.__engine));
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
    const board = document.querySelector('#game-canvas').getBoundingClientRect();
    return {
      boardTop: board.top,
      boardHeight: board.height,
      barHeight: bar.getBoundingClientRect().height,
      logicalHeight: engine.gameConfig.canvas.logicalHeight,
      dangerLineY: engine.gameConfig.canvas.dangerLineY,
      barOverflow: bar.scrollWidth - bar.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      buttons: ['#btn-menu', '#btn-hint-replay', '#btn-fullscreen-hud'].map(rect).filter(Boolean)
        .map((r) => ({ width: r.width, height: r.height, top: r.top, left: r.left, right: r.right })),
      scoreRunsOver: (() => {
        const value = document.querySelector('#hud-score-value');
        const text = document.createRange();
        text.selectNodeContents(value);
        const column = value.closest('.hud-stat-score').getBoundingClientRect();
        return text.getBoundingClientRect().right - column.right;
      })(),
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
  assert.equal(now.boardTop, start.boardTop, `${label}: the board moved`);
  assert.equal(now.boardHeight, start.boardHeight, `${label}: the board was resized`);
  assert.ok(now.barOverflow <= TOLERANCE_PX, `${label}: the HUD bar overflows by ${now.barOverflow}px`);
  assert.ok(now.pageOverflow <= TOLERANCE_PX, `${label}: the page scrolls sideways`);
  for (const button of now.buttons) {
    assert.ok(button.width >= TOUCH_TARGET_PX && button.height >= TOUCH_TARGET_PX, `${label}: a HUD button is under 44px`);
    assert.equal(button.top, now.buttons[0].top, `${label}: the buttons left the first line`);
  }
  assert.ok(now.scoreRunsOver <= TOLERANCE_PX, `${label}: the score runs ${now.scoreRunsOver}px past its column`);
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

/** A real finger drag, sent to the browser's input pipeline. */
async function touchDrag(cdp, { x, y }, distance) {
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x, y }]);
  for (let step = 1; step <= DRAG_STEPS; step++) {
    await send('touchMove', [{ x: x + (distance * step) / DRAG_STEPS, y }]);
  }
  await send('touchEnd', []);
}

/**
 * Stops the running game from refreshing the HUD: any refresh would take back the badges and
 * labels a test forces, and with them the overflow of the strip.
 */
const holdHud = (page) =>
  page.evaluate(() => {
    window.__heldRefresh = window.__engine.onStateChange;
    window.__engine.onStateChange = () => {};
  });

const releaseHud = (page) =>
  page.evaluate(() => {
    window.__engine.onStateChange = window.__heldRefresh;
  });

/** Scroll offset and end of the badge strip, read once the offset holds still for two frames. */
const settledStrip = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const row = document.querySelector('.hud-badges-row');
        let left = row.scrollLeft;
        let still = 0;
        const tick = () => {
          still = row.scrollLeft === left ? still + 1 : 0;
          left = row.scrollLeft;
          if (still < 2) {
            requestAnimationFrame(tick);
          } else {
            done({ left, end: row.scrollWidth - row.clientWidth });
          }
        };
        requestAnimationFrame(tick);
      })
  );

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

/**
 * Windows fonts are narrower than the Linux and Android ones: the second pass renders the HUD
 * about 15% wider, so a text that only just fits on this machine is caught.
 */
const FONT_PASSES = Object.freeze({
  'system font': null,
  'wide font': '* { font-family: Verdana, "DejaVu Sans", sans-serif !important; }'
});

for (const viewport of PHONES) {
  for (const [language, [fontName, fontCss]] of ['fr', 'en'].flatMap((id) => Object.entries(FONT_PASSES).map((pass) => [id, pass]))) {
    test(`${viewport.width}x${viewport.height} ${language} ${fontName}: scores, badges and labels never move the danger line`, async () => {
      const { context, page, errors } = await openPhone(viewport, language);
      try {
        if (fontCss) {
          // Through the CSSOM: the page's policy refuses an injected style element.
          await page.evaluate((rule) => {
            const sheet = document.styleSheets[document.styleSheets.length - 1];
            sheet.insertRule(rule, sheet.cssRules.length);
          }, fontCss);
        }
        for (const mode of MODES) {
          await startMode(page, mode);
          const start = await measure(page);
          assertSameBoard(start, start, `${mode} start`);
          await driveBadges(page);
          assertSameBoard(start, await measure(page), `${mode} driven`);
          await holdHud(page);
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
          await releaseHud(page);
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

  test(`${viewport.width}x${viewport.height}: a touch drag swipes the badge strip to its last badge`, async () => {
    const { context, page } = await openPhone(viewport, 'fr');
    try {
      await startMode(page, 'flux');
      await holdHud(page);
      await forceAllBadges(page, LOCALES.fr.hud.stats.quotaWarning.badge);
      // A game refresh in the middle of the drags must leave the forced strip alone.
      await page.evaluate(() => window.__engine.notifyUI());
      // A finger lands on a badge: the gaps of the strip let taps through to the board.
      const finger = await page.evaluate(() => {
        const row = document.querySelector('.hud-badges-row').getBoundingClientRect();
        const badges = [...document.querySelectorAll('.hud-badges-row > .hud-badge:not(.hidden)')].map((b) => b.getBoundingClientRect());
        const shown = badges.filter((r) => r.left >= row.left && r.right <= row.right).at(-1) || badges[0];
        return { x: shown.left + Math.min(shown.width, row.width) / 2, y: shown.top + shown.height / 2, width: row.width };
      });
      const cdp = await context.newCDPSession(page);
      let strip = await settledStrip(page);
      assert.ok(strip.end > 0, 'the badges do not overflow the strip');
      for (let swipe = 0; swipe < MAX_SWIPES && strip.left < strip.end - TOLERANCE_PX; swipe++) {
        await touchDrag(cdp, finger, -finger.width / 2);
        strip = await settledStrip(page);
      }
      const reach = await page.evaluate(() => {
        const row = document.querySelector('.hud-badges-row');
        const last = [...row.querySelectorAll(':scope > .hud-badge:not(.hidden)')]
          .sort((a, b) => a.getBoundingClientRect().right - b.getBoundingClientRect().right)
          .at(-1);
        const r = last.getBoundingClientRect();
        return { scrolled: row.scrollLeft, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === last };
      });
      assert.ok(reach.scrolled > 0, 'the drag did not scroll the strip');
      assert.ok(reach.hit, `the last badge is out of reach at ${strip.left} of ${strip.end}px`);
    } finally {
      await context.close();
    }
  });

  test(`${viewport.width}x${viewport.height}: the storage warning badge has a touch-sized tap area`, async () => {
    const { context, page } = await openPhone(viewport, 'fr');
    try {
      await startMode(page, 'campaign');
      await driveBadges(page);
      const hits = await page.evaluate((reach) => {
        const badge = document.querySelector('.hud-badge.quota-warning');
        badge.scrollIntoView({ inline: 'center', block: 'nearest' });
        const r = badge.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const middle = r.top + r.height / 2;
        return [middle - reach, middle, middle + reach].map((y) => document.elementFromPoint(x, y) === badge);
      }, TOUCH_TARGET_PX / 2 - TOLERANCE_PX);
      assert.deepEqual(hits, [true, true, true]);
    } finally {
      await context.close();
    }
  });

  test(`${viewport.width}x${viewport.height}: the first HUD row is centred alone and keeps a top gap above badges`, async () => {
    const { context, page } = await openPhone(viewport, 'fr');
    try {
      await startMode(page, 'campaign');
      const rows = () =>
        page.evaluate(() => {
          const bar = document.querySelector('.hud-bar').getBoundingClientRect();
          const menu = document.querySelector('#btn-menu').getBoundingClientRect();
          return {
            above: menu.top - bar.top,
            below: bar.bottom - menu.bottom,
            barHeight: bar.height,
            boardTop: document.querySelector('#game-canvas').getBoundingClientRect().top,
            badges: document.querySelectorAll('.hud-badges-row > :not(.hidden)').length
          };
        });
      const alone = await rows();
      assert.equal(alone.badges, 0);
      assert.ok(Math.abs(alone.above - alone.below) <= TOLERANCE_PX, `${alone.above}px above, ${alone.below}px below`);
      await driveBadges(page);
      const badged = await rows();
      assert.ok(badged.badges > 0);
      assert.equal(badged.above, HUD_TOP_GAP_PX);
      assert.equal(badged.barHeight, alone.barHeight);
      assert.equal(badged.boardTop, alone.boardTop);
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
          rowHeight: row.getBoundingClientRect().height,
          starHeight: (() => {
            const probe = row.cloneNode();
            probe.textContent = row.textContent.trim().charAt(0);
            row.after(probe);
            const { height } = probe.getBoundingClientRect();
            probe.remove();
            return height;
          })(),
          labelTop: label.getBoundingClientRect().top,
          rowSize: Number.parseFloat(getComputedStyle(row).fontSize),
          labelSize: Number.parseFloat(getComputedStyle(label).fontSize)
        };
      });
      assert.ok(layout.rowHeight <= layout.starHeight + TOLERANCE_PX, 'the stars wrap onto a second line');
      assert.ok(layout.labelTop >= layout.rowBottom - TOLERANCE_PX, 'the label sits below the stars');
      assert.ok(layout.rowSize >= 2 * layout.labelSize, 'the stars are much larger than the label');
    } finally {
      await context.close();
    }
  });
}

/** A standard pad read by navigator.getGamepads from window.__pads. */
function installPadStub() {
  window.__pads = [];
  navigator.getGamepads = () => window.__pads;
  window.__connectPad = () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    window.__pads = [{ index: 0, id: 'stub pad', mapping: 'standard', connected: true, buttons, axes: [0, 0, 0, 0] }];
    const event = new Event('gamepadconnected');
    event.gamepad = window.__pads[0];
    window.dispatchEvent(event);
  };
}

const PHONE = PHONES[0];
/** A browser toolbar sliding in, or fullscreen being left. */
const TOOLBAR_PX = 56;
/** How far above the line the sphere at risk is left. */
const LINE_GAP_PX = 6;
const AIM_TARGETS = Object.freeze([{ x: 110, y: 420 }, { x: 360, y: 300 }]);
const AIM_TOLERANCE_RAD = 0.02;
/** Bound on the frames a shot takes to settle. */
const SHOT_TIMEOUT_MS = 30000;

const CHANGES = Object.freeze({
  'a browser toolbar': (page) => page.setViewportSize({ width: PHONE.width, height: PHONE.height - TOOLBAR_PX }),
  'a rotation to landscape': (page) => page.setViewportSize({ width: PHONE.height, height: PHONE.width }),
  'a gamepad plugged in': async (page) => {
    await page.evaluate(() => window.__connectPad());
    // The first press switches the input mode, which moves the launcher dock below the board.
    await page.evaluate(() => Object.assign(window.__pads[0].buttons[12], { pressed: true, value: 1 }));
    await page.waitForFunction(() => Object.values(document.documentElement.dataset).includes('gamepad'));
    await page.evaluate(() => Object.assign(window.__pads[0].buttons[12], { pressed: false, value: 0 }));
  }
});

async function shootOnce(page) {
  await page.waitForFunction(() => !window.__engine.isStageChanging());
  await page.evaluate(() => window.__engine.shoot());
  await page.waitForFunction(() => !window.__engine.physicsWorld.projectile, null, { timeout: SHOT_TIMEOUT_MS });
}

/** Anchors a sphere just above the danger line, where any rise of the line ends the run. */
const leaveSphereAtRisk = (page) =>
  page.evaluate((gap) => {
    const engine = window.__engine;
    engine.dismissLevelIntro();
    const sphere = engine.physicsWorld.balls[0];
    sphere.isAnchor = true;
    sphere.x = sphere.anchorX = 60;
    sphere.y = sphere.anchorY = engine.gameConfig.canvas.dangerLineY - sphere.radius - gap;
    sphere.prevX = sphere.x;
    sphere.prevY = sphere.y;
  }, LINE_GAP_PX);

const boardState = (page) =>
  page.evaluate(() => {
    const engine = window.__engine;
    const { logicalWidth, logicalHeight, dangerLineY, launcherY } = engine.gameConfig.canvas;
    const board = document.querySelector('#game-canvas').getBoundingClientRect();
    return {
      state: engine.state,
      logicalHeight,
      dangerLineY,
      launcherY,
      stretch: board.width / board.height - logicalWidth / logicalHeight,
      onScreen: board.bottom <= window.innerHeight + 1 && board.right <= window.innerWidth + 1
    };
  });

/** Aims with the pointer at a logical point of the board and returns the error of the aim. */
async function aimError(page, target) {
  const point = await page.evaluate(({ x, y }) => {
    const engine = window.__engine;
    const { logicalWidth, logicalHeight } = engine.gameConfig.canvas;
    const board = document.querySelector('#game-canvas').getBoundingClientRect();
    const spec = engine.getLauncherSpec();
    engine.releaseAimLock();
    return {
      clientX: board.left + (x / logicalWidth) * board.width,
      clientY: board.top + (y / logicalHeight) * board.height,
      angle: Math.atan2(y - spec.y, x - spec.x)
    };
  }, target);
  await page.mouse.move(point.clientX, point.clientY, { steps: 4 });
  return Math.abs((await page.evaluate(() => window.__engine.aimAngle)) - point.angle);
}

for (const [name, change] of Object.entries(CHANGES)) {
  test(`${name} after the first shot moves neither the board nor the danger line`, async () => {
    const { context, page, errors } = await openPhone(PHONE, 'en', { initScript: installPadStub });
    try {
      await startMode(page, 'flux');
      await shootOnce(page);
      await leaveSphereAtRisk(page);
      const before = await boardState(page);

      await change(page);
      await settle(page);
      await page.evaluate(() => window.__engine.checkDangerLineBreach());
      const after = await boardState(page);

      assert.equal(after.state, 'playing');
      assert.deepEqual(
        [after.logicalHeight, after.dangerLineY, after.launcherY],
        [before.logicalHeight, before.dangerLineY, before.launcherY]
      );
      assert.ok(Math.abs(after.stretch) < 0.01, `the board is stretched by ${after.stretch}`);
      assert.ok(after.onScreen, 'the board does not fit the viewport');
      for (const target of AIM_TARGETS) {
        const error = await aimError(page, target);
        assert.ok(error <= AIM_TOLERANCE_RAD, `aim is off by ${error} rad at ${target.x},${target.y}`);
      }
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a restart after the first shot takes the viewport of the moment', async () => {
  const { context, page, errors } = await openPhone(PHONE, 'en');
  try {
    await startMode(page, 'flux');
    await shootOnce(page);
    const tall = await boardState(page);
    await page.setViewportSize({ width: PHONE.width, height: PHONE.height - TOOLBAR_PX });
    await settle(page);
    await page.evaluate(() => window.__engine.restartCurrent());
    await settle(page);
    const fresh = await boardState(page);
    assert.ok(fresh.logicalHeight < tall.logicalHeight, `${fresh.logicalHeight} is not under ${tall.logicalHeight}`);
    assert.ok(Math.abs(fresh.stretch) < 0.01);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

/** Play after Resume long enough for the board to be judged against the line. */
const RESUMED_PLAY_MS = 1500;

const RELOADS = Object.freeze({
  'a shorter viewport': { width: PHONE.width, height: 720 },
  landscape: { width: PHONE.height, height: PHONE.width }
});

const RESUMED_MODES = Object.freeze({
  endless: () => window.__engine.startEndlessMode(),
  campaign: () => window.__engine.startCampaignLevel(2),
  classic: () => window.__engine.startClassicMode(1)
});

for (const [mode, start] of Object.entries(RESUMED_MODES)) {
  for (const [where, size] of Object.entries(RELOADS)) {
    test(`a ${mode} run reloaded on ${where} keeps its board and goes on`, async () => {
      const { context, page, errors } = await openPhone(PHONE, 'en');
      try {
        await page.evaluate(start);
        await settle(page);
        await shootOnce(page);
        await leaveSphereAtRisk(page);
        await page.evaluate(() => window.__engine.saveRunSnapshot({ force: true }));
        const before = await boardState(page);

        await page.setViewportSize(size);
        await page.reload();
        await captureEngine(page);
        await settle(page);
        assert.equal(await page.evaluate(() => window.__engine.state), 'paused');
        await page.evaluate(() => window.__engine.togglePause());
        await page.waitForTimeout(RESUMED_PLAY_MS);
        const after = await boardState(page);

        assert.equal(after.state, 'playing', 'the run ended by itself');
        assert.deepEqual(
          [after.logicalHeight, after.dangerLineY, after.launcherY],
          [before.logicalHeight, before.dangerLineY, before.launcherY]
        );
        assert.ok(Math.abs(after.stretch) < 0.01);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }
}
