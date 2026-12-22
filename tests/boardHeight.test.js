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
 * The board height follows the viewport until the first shot of a run, then stays until a new
 * board is built, including across a save and a reload.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { GameEngine } from '../src/game/GameEngine.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { configRegistry } from '../src/core/ConfigRegistry.js';
import { applyWorldGeometry } from '../src/core/WorldGeometry.js';
import { syncAdaptiveCanvasHeight } from '../src/ui/UIHelpers.js';

const loadJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const NAMES = ['game', 'physics', 'balls', 'obstacles', 'levels', 'campaign', 'campaignTuning', 'flux'];
const configs = Object.fromEntries(NAMES.map((name) => [`${name}Config`, loadJson(`configs/${name}.json`)]));
for (const name of NAMES) {
  configRegistry.configs.set(name, configs[`${name}Config`]);
}

const TALL = { width: 374, height: 700 };
const SHORT = { width: 374, height: 640 };

/** An engine and the minimal UI that fits its board to a phone stage, as UIManager does. */
const createGame = (stage = TALL, storage = null) => {
  const storageManager = storage || new StorageManager();
  if (!storage) {
    storageManager.init();
  }
  const gameConfig = structuredClone(configs.gameConfig);
  applyWorldGeometry(gameConfig);
  const engine = new GameEngine({
    ...configs,
    gameConfig,
    audioManager: { playEffect: () => {}, stopAll: () => {}, isMuted: () => true, setMuted: () => {} },
    storageManager,
    onStateChange: () => {}
  });
  const viewport = { ...stage };
  const renderer = { logicalWidth: gameConfig.canvas.logicalWidth, logicalHeight: gameConfig.canvas.logicalHeight };
  const ui = {
    gameConfig,
    engine,
    renderer,
    elements: { stageContainer: { getBoundingClientRect: () => ({ ...viewport }) } }
  };
  engine.boardGeometrySync = (options) => syncAdaptiveCanvasHeight(ui, options);
  const sync = (next = viewport) => {
    Object.assign(viewport, next);
    syncAdaptiveCanvasHeight(ui);
  };
  sync();
  return { engine, renderer, storageManager, canvas: gameConfig.canvas, sync };
};

const withPhoneWindow = (run) => () => {
  const previous = globalThis.window;
  globalThis.window = { innerWidth: 390, innerHeight: 844 };
  try {
    run();
  } finally {
    globalThis.window = previous;
  }
};

const shootAndSettle = (engine) => {
  for (let i = 0; i < 600 && engine.isStageChanging(); i++) {
    engine.update();
  }
  engine.shoot();
  for (let i = 0; i < 6000 && engine.physicsWorld.projectile; i++) {
    engine.update();
  }
};

test('the height follows the viewport before the first shot and is frozen after it', withPhoneWindow(() => {
  const game = createGame(SHORT);
  game.engine.startFluxRun('height');
  const early = game.canvas.logicalHeight;
  game.sync(TALL);
  assert.ok(game.canvas.logicalHeight > early, 'a late layout still counts before the first shot');

  const { logicalHeight, dangerLineY, launcherY } = game.canvas;
  shootAndSettle(game.engine);
  game.sync(SHORT);
  assert.deepEqual(
    [game.canvas.logicalHeight, game.canvas.dangerLineY, game.canvas.launcherY, game.renderer.logicalHeight],
    [logicalHeight, dangerLineY, launcherY, logicalHeight]
  );
}));

test('a restart and a new level take the current viewport', withPhoneWindow(() => {
  const game = createGame(TALL);
  game.engine.startCampaignLevel(1);
  const tall = game.canvas.logicalHeight;
  shootAndSettle(game.engine);
  game.sync(SHORT);
  assert.equal(game.canvas.logicalHeight, tall);
  game.engine.restartCurrent();
  assert.ok(game.canvas.logicalHeight < tall);
  assert.equal(game.renderer.logicalHeight, game.canvas.logicalHeight);
}));

test('a full stage rebuild takes the current viewport and stays frozen on it', withPhoneWindow(() => {
  const game = createGame(TALL);
  game.engine.startClassicMode(1);
  const tall = game.canvas.logicalHeight;
  shootAndSettle(game.engine);
  game.sync(SHORT);
  game.engine.completeClassicStage();
  const rebuilt = game.canvas.logicalHeight;
  assert.ok(rebuilt < tall);
  game.sync(TALL);
  assert.equal(game.canvas.logicalHeight, rebuilt);
}));

test('a restored run keeps its saved height and line on a different viewport', withPhoneWindow(() => {
  const first = createGame(TALL);
  first.engine.startFluxRun('height');
  shootAndSettle(first.engine);
  first.engine.saveRunSnapshot({ force: true });
  const { logicalHeight, dangerLineY } = first.canvas;

  const second = createGame(SHORT, first.storageManager);
  assert.equal(second.engine.restoreSavedRun(), true);
  assert.deepEqual(
    [second.canvas.logicalHeight, second.canvas.dangerLineY, second.renderer.logicalHeight],
    [logicalHeight, dangerLineY, logicalHeight]
  );
  second.sync(SHORT);
  assert.equal(second.canvas.logicalHeight, logicalHeight);
}));

test('a saved height outside the configured bounds is ignored', withPhoneWindow(() => {
  const first = createGame(TALL);
  first.engine.startFluxRun('height');
  shootAndSettle(first.engine);
  first.engine.saveRunSnapshot({ force: true });
  const snapshot = first.storageManager.loadRunSnapshot();
  snapshot.boardHeight = first.canvas.maxAdaptiveLogicalHeight * 2;
  first.storageManager.saveRunSnapshot(snapshot);

  const second = createGame(SHORT, first.storageManager);
  const viewportHeight = second.canvas.logicalHeight;
  assert.equal(second.engine.restoreSavedRun(), true);
  assert.equal(second.canvas.logicalHeight, viewportHeight);
}));
