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

/* Board drawing defects: the launcher queue side and the arena theme tints. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Renderer } from '../src/game/Renderer.js';

const loadJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const gameConfig = loadJson('configs/game.json');
const ballsConfig = loadJson('configs/balls.json');
const obstaclesConfig = loadJson('configs/obstacles.json');

/** Canvas whose context records every call and every property write. */
const recordingCanvas = (log) => {
  const gradient = { addColorStop: (...args) => log.push(['addColorStop', ...args]) };
  const ctx = new Proxy({}, {
    get: (target, prop) => (prop in target ? target[prop] : (...args) => {
      log.push([prop, ...args]);
      return String(prop).startsWith('create') ? gradient : { width: 0 };
    }),
    set: (target, prop, value) => {
      log.push(['set', prop, value]);
      target[prop] = value;
      return true;
    }
  });
  return { width: 0, height: 0, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) };
};

const createRenderer = (log = []) => {
  const renderer = new Renderer(recordingCanvas(log), gameConfig, ballsConfig, obstaclesConfig);
  renderer.createLayerCanvas = () => recordingCanvas(log);
  return renderer;
};

const queuePositions = (nextOffsetX) => {
  const log = [];
  const renderer = createRenderer(log);
  renderer.drawBallAt = () => {};
  const [nextX, nextY, radius] = [300, 700, 19];
  renderer.drawUpcomingBalls(recordingCanvas(log).getContext(), ['red', 'blue'], nextX, nextY, radius, 0, nextOffsetX);
  return log.filter(([call]) => call === 'translate').map(([, x]) => x - nextX);
};

test('the queue of upcoming spheres steps away from the launcher on both sides', () => {
  const spacing = Math.abs(gameConfig.canvas.upcomingBallSpacingX);
  assert.deepEqual(queuePositions(gameConfig.canvas.nextBallOffsetX), [-spacing, -2 * spacing], 'next sphere on the left');
  assert.deepEqual(queuePositions(60), [spacing, 2 * spacing], 'next sphere on the right (Orbital)');
});

const staticLayerValues = (themeId) => {
  const log = [];
  const renderer = createRenderer(log);
  renderer.setArenaTheme(themeId);
  log.length = 0;
  renderer.buildStaticLayer();
  return log.flat();
};

test('every key of every arena theme is drawn on the board', () => {
  const themes = Object.entries(gameConfig.arenaThemes).filter(([, spec]) => Object.keys(spec).some((key) => key !== 'cost'));
  assert.ok(themes.length >= 3, 'the paid themes are covered');
  for (const [themeId, spec] of themes) {
    const drawn = staticLayerValues(themeId);
    for (const [key, value] of Object.entries(spec)) {
      if (key !== 'cost') {
        assert.ok(drawn.includes(value), `${themeId}.${key} is never drawn`);
      }
    }
  }
});

test('the default arena keeps the base grid tint', () => {
  const drawn = staticLayerValues('deepSpace');
  assert.ok(drawn.includes(gameConfig.theme.gridLineColor));
  assert.ok(drawn.includes(gameConfig.theme.gridNodeColor));
});

test('switching high contrast rebuilds the static layer', () => {
  const renderer = createRenderer();
  renderer.buildStaticLayer();
  assert.equal(renderer.staticLayerDirty, false);
  renderer.setHighContrast(true);
  assert.equal(renderer.staticLayerDirty, true);
});
