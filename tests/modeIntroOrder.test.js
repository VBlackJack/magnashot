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
 * First visit to a mode: its objective banner shows alone, and the discovery hint waits for it
 * without being learned or using up any of its turns.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { GameEngine } from '../src/game/GameEngine.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { configRegistry } from '../src/core/ConfigRegistry.js';
import { isHintOnHold } from '../src/game/EngineDiscovery.js';
import { GAME_MODES, BOARD_MECHANICS } from '../src/core/Constants.js';
import { DISCOVERY_INTERACTIONS } from '../src/game/Discovery.js';

const loadJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const configs = Object.fromEntries(
  ['game', 'physics', 'balls', 'obstacles', 'levels', 'campaign', 'campaignTuning', 'flux'].map((name) => [
    `${name}Config`,
    loadJson(`configs/${name}.json`)
  ])
);

for (const name of ['game', 'physics', 'balls', 'obstacles', 'levels', 'campaign', 'flux']) {
  configRegistry.configs.set(name, configs[`${name}Config`]);
}

const createEngine = () => {
  const storageManager = new StorageManager();
  storageManager.init();
  return new GameEngine({
    ...configs,
    audioManager: { playEffect: () => {}, stopAll: () => {}, isMuted: () => true, setMuted: () => {} },
    storageManager,
    onStateChange: () => {}
  });
};

const ARCADE_STARTS = Object.freeze({
  [GAME_MODES.FLUX]: (engine) => engine.startFluxRun('intro-order'),
  [GAME_MODES.PINBALL]: (engine) => engine.startPinballMode(),
  [GAME_MODES.CONVOY]: (engine) => engine.startConvoyMode(),
  [GAME_MODES.ORBITAL]: (engine) => engine.startOrbitalMode(),
  [GAME_MODES.CASCADE]: (engine) => engine.startCascadeMode()
});

const playTurn = (engine) => {
  engine.hasFiredInRound = true;
  engine.handlePostTurnCleanup(true);
};

for (const [mode, start] of Object.entries(ARCADE_STARTS)) {
  test(`${mode}: the first visit shows the objective banner and holds the pending hint`, () => {
    const engine = createEngine();
    start(engine);
    assert.equal(engine.levelIntro?.arcadeMode, mode, 'the objective banner comes first');
    assert.ok(engine.activeDiscoveryId, 'a hint is pending');
    assert.equal(isHintOnHold(engine), true, 'and it is held back');
    assert.equal(engine.getDiscoveryPulseTarget(), null);

    const pending = engine.activeDiscoveryId;
    engine.dismissLevelIntro();
    assert.equal(isHintOnHold(engine), false, 'closing the banner lets the hint in');
    assert.equal(engine.activeDiscoveryId, pending);
  });
}

test('a shot fired from under the banner neither teaches the held hint nor uses up its turns', () => {
  const engine = createEngine();
  engine.startFluxRun('intro-order');
  const pending = engine.activeDiscoveryId;
  assert.equal(pending, BOARD_MECHANICS.BASICS);
  while (engine.isStageChanging()) {
    engine.update();
  }
  engine.shoot();
  assert.equal(engine.levelIntro, null, 'the shot closes the banner');
  assert.equal(isHintOnHold(engine), true, 'the hint waits for the turn to end');
  engine.recordDiscoveryInteraction(DISCOVERY_INTERACTIONS.SHOT);
  assert.equal(engine.storageManager.getDiscoveries()[pending], undefined, 'not learned unseen');
  playTurn(engine);
  assert.equal(isHintOnHold(engine), false);
  assert.equal(engine.activeDiscoveryId, pending, 'still pending, now visible');
  assert.equal(engine.discoveryTurnCount, 0, 'the turn under the banner is not counted');
});

test('the Daily mutator banner also comes before the hint', () => {
  const engine = createEngine();
  engine.startDailyChallenge();
  assert.ok(engine.levelIntro?.mutatorKey);
  assert.ok(engine.activeDiscoveryId);
  assert.equal(isHintOnHold(engine), true);
});

test('the hint replay never leaves two banners up', () => {
  const engine = createEngine();
  engine.startFluxRun('intro-order');
  engine.dismissLevelIntro();
  assert.equal(engine.replayLevelHints(), true);
  assert.equal(engine.levelIntro?.arcadeMode, GAME_MODES.FLUX);
  assert.equal(isHintOnHold(engine), true, 'the replayed banner holds the hint again');
  assert.equal(engine.replayLevelHints(), true);
  assert.equal(engine.levelIntro, null, 'the replayed hints take over from the banner');
  assert.ok(engine.activeDiscoveryId);
});

test('a later visit opens straight on the hint', () => {
  const engine = createEngine();
  engine.startFluxRun('intro-order');
  engine.startFluxRun('intro-order');
  assert.equal(engine.levelIntro, null);
  assert.ok(engine.activeDiscoveryId);
  assert.equal(isHintOnHold(engine), false);
});

test('a hint replay in the Campaign closes the level banner', () => {
  const engine = createEngine();
  engine.storageManager.markDiscovered(configs.gameConfig.onboarding.order);
  engine.startCampaignLevel(1);
  assert.ok(engine.levelIntro, 'a first play carries a level banner');
  assert.equal(engine.replayLevelHints(), true);
  assert.equal(engine.levelIntro, null);
  assert.ok(engine.activeDiscoveryId, 'the replayed hint is up alone');
});

/** Frames a single shot may take to settle before the test gives up. */
const SETTLE_FRAME_LIMIT = 6000;

const EVERY_ARCADE_START = Object.freeze({
  ...ARCADE_STARTS,
  [GAME_MODES.CLASSIC]: (engine) => engine.startClassicMode(1),
  [GAME_MODES.BLITZ]: (engine) => engine.startBlitzMode(),
  [GAME_MODES.BOSS_RUSH]: (engine) => engine.startBossRushMode(1),
  [GAME_MODES.HEX_GRID]: (engine) => engine.startHexGridMode(),
  [GAME_MODES.MERGE]: (engine) => engine.startMergeMode(),
  [GAME_MODES.SLINGSHOT]: (engine) => engine.startSlingshotMode(1)
});

for (const [mode, start] of Object.entries(EVERY_ARCADE_START)) {
  test(`${mode}: the held hint is released when the first real shot settles`, () => {
    const engine = createEngine();
    start(engine);
    for (let i = 0; i < SETTLE_FRAME_LIMIT && engine.isStageChanging(); i++) {
      engine.update();
    }
    engine.shoot();
    assert.equal(engine.levelIntro, null);
    for (let i = 0; i < SETTLE_FRAME_LIMIT && (engine.physicsWorld.projectile || isHintOnHold(engine)); i++) {
      engine.update();
    }
    assert.equal(engine.physicsWorld.projectile, null, 'the shot settled');
    assert.equal(isHintOnHold(engine), false, 'the hint is free to show');
  });
}

test('a hint replay in a Puzzle keeps the goal for after the hints', () => {
  const engine = createEngine();
  engine.startPuzzleMode(1);
  const goal = engine.levelIntro;
  assert.ok(goal?.puzzleStage);
  assert.equal(engine.replayLevelHints(), true);
  while (engine.activeDiscoveryId) {
    engine.dismissDiscovery();
  }
  assert.equal(engine.levelIntro, goal);
});
