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

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { highestClearedByUnlock, isSkipOffered, normalizeSkippedLevels } from '../src/core/LevelSkip.js';
import { configRegistry } from '../src/core/ConfigRegistry.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { createVersusStorageView } from '../src/core/StorageView.js';
import { exportProgress, importProgress, parseProgress } from '../src/core/ProgressBackup.js';
import { GameEngine } from '../src/game/GameEngine.js';
import { GAME_OVER_REASONS, GAME_STATES } from '../src/core/Constants.js';
import { applyWorldGeometry } from '../src/core/WorldGeometry.js';

const loadJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const gameConfig = applyWorldGeometry(loadJson('./configs/game.json'));
const configs = {
  game: gameConfig,
  physics: loadJson('./configs/physics.json'),
  balls: loadJson('./configs/balls.json'),
  obstacles: loadJson('./configs/obstacles.json'),
  levels: loadJson('./configs/levels.json'),
  campaign: loadJson('./configs/campaign.json'),
  flux: loadJson('./configs/flux.json'),
  audio: loadJson('./configs/audio.json')
};
for (const [name, value] of Object.entries(configs)) {
  configRegistry.configs.set(name, value);
}

const CFG = gameConfig.levelSkip;
const { prefix, keys } = gameConfig.storage;
const SKIPPED_KEY = prefix + keys.skippedLevels;
const STUCK_LEVEL = 6;

const createFakeStorage = () => {
  const data = new Map();
  return {
    data,
    get length() { return data.size; },
    key(i) { return [...data.keys()][i] ?? null; },
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
    clear() { data.clear(); }
  };
};

/** Runs fn over a fresh storage (seeded with `entries`, short storage key names), then restores the global. */
const withStorage = (fn, entries = {}) => {
  const previous = globalThis.localStorage;
  const local = createFakeStorage();
  local.setItem(prefix + keys.schemaVersion, '9');
  for (const [name, value] of Object.entries(entries)) {
    local.setItem(prefix + keys[name], value);
  }
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });
  try {
    const storage = new StorageManager();
    storage.init();
    return fn(storage, local);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true, writable: true });
  }
};

const createEngine = (storageManager) => new GameEngine({
  gameConfig,
  physicsConfig: configs.physics,
  ballsConfig: configs.balls,
  obstaclesConfig: configs.obstacles,
  levelsConfig: configs.levels,
  campaignConfig: configs.campaign,
  campaignTuning: loadJson('./configs/campaignTuning.json'),
  fluxConfig: configs.flux,
  audioManager: { playEffect: () => {}, stopAll: () => {}, isMuted: () => true, setMuted: () => {} },
  storageManager,
  onStateChange: () => {}
});

/** Levels below the stuck one cleared, the stuck one the furthest unlocked. */
const stuckSave = () => {
  const levels = {};
  for (let id = 1; id < STUCK_LEVEL; id++) {
    levels[id] = { stars: 2, bestScore: 100 };
  }
  return { levelStats: JSON.stringify(levels), unlockedLevel: String(STUCK_LEVEL) };
};

const lose = (engine, times) => {
  for (let i = 0; i < times; i++) {
    engine.startCampaignLevel(STUCK_LEVEL);
    engine.triggerGameOver(GAME_OVER_REASONS.OUT_OF_SHOTS);
  }
};

test('a skip is offered after enough losses on a level never cleared, not on the last one', () => {
  const level = { levelId: 6, lastLevelId: 10, unlockedLevel: 6, isCleared: false, fails: CFG.lossesRequired };
  assert.equal(CFG.lossesRequired, 5);
  assert.equal(isSkipOffered(level, CFG), true);
  assert.equal(isSkipOffered({ ...level, fails: CFG.lossesRequired - 1 }, CFG), false);
  assert.equal(isSkipOffered({ ...level, isCleared: true }, CFG), false);
  assert.equal(isSkipOffered({ ...level, unlockedLevel: 7 }, CFG), false, 'the next level is already open');
  assert.equal(isSkipOffered({ ...level, lastLevelId: 6 }, CFG), false);
});

test('a skipped level is not a cleared one until it has a result', () => {
  assert.equal(highestClearedByUnlock(7, [], {}), 6);
  assert.equal(highestClearedByUnlock(8, [6, 7], {}), 5);
  assert.equal(highestClearedByUnlock(7, [6], { 6: { stars: 1 } }), 6);
  assert.equal(highestClearedByUnlock(2, [1], {}), 0);
  assert.deepEqual(normalizeSkippedLevels([3, 3, '4', -1, 1.5, 10, 4], 10), [3, 4]);
  assert.deepEqual(normalizeSkippedLevels({ 3: true }, 10), []);
});

test('the engine skips to the next level without any reward of a clear', () => {
  withStorage((storage, local) => {
    const engine = createEngine(storage);
    lose(engine, CFG.lossesRequired - 1);
    assert.equal(engine.canSkipLevel(), false);
    lose(engine, 1);
    assert.equal(engine.canSkipLevel(), true);

    const before = {
      coins: storage.getCoins(),
      stars: storage.getTotalStars(),
      xp: storage.getPlayerRank().xp,
      achievements: storage.getUnlockedAchievements(),
      bounties: JSON.stringify(storage.getDailyBountiesState())
    };
    assert.equal(engine.skipLevel(), true);

    assert.equal(engine.state, GAME_STATES.PLAYING);
    assert.equal(engine.currentLevelId, STUCK_LEVEL + 1);
    assert.equal(storage.getUnlockedLevel(), STUCK_LEVEL + 1);
    assert.equal(storage.getClearedCampaignLevel(), STUCK_LEVEL - 1);
    assert.equal(storage.getLevelStats()[STUCK_LEVEL], undefined);
    assert.deepEqual(JSON.parse(local.getItem(SKIPPED_KEY)), [STUCK_LEVEL]);
    assert.deepEqual({
      coins: storage.getCoins(),
      stars: storage.getTotalStars(),
      xp: storage.getPlayerRank().xp,
      achievements: storage.getUnlockedAchievements(),
      bounties: JSON.stringify(storage.getDailyBountiesState())
    }, before);
    assert.equal(engine.skipLevel(), false, 'a level in play is not skipped');
  }, stuckSave());
});

test('a duel board never skips', () => {
  withStorage((storage) => {
    lose(createEngine(storage), CFG.lossesRequired);
    const view = createVersusStorageView(storage);
    assert.equal(view.canSkipLevel(STUCK_LEVEL), false);
    assert.equal(view.skipLevel(STUCK_LEVEL), false);
    assert.equal(storage.getUnlockedLevel(), STUCK_LEVEL);
    assert.deepEqual(view.getSkippedLevels(), []);
  }, stuckSave());
});

test('importing a backup without skips clears the stored ones', () => {
  withStorage((storage, local) => {
    const backup = JSON.parse(exportProgress(local, gameConfig.storage));
    assert.equal(backup.fields.skippedLevels, `[${STUCK_LEVEL}]`);
    delete backup.fields.skippedLevels;
    importProgress(local, gameConfig.storage, parseProgress(JSON.stringify(backup), gameConfig.storage));
    assert.equal(local.getItem(SKIPPED_KEY), null);
  }, { skippedLevels: `[${STUCK_LEVEL}]`, unlockedLevel: String(STUCK_LEVEL + 1) });
});

test('with full storage a skip unlocks nothing', () => {
  const stuck = {
    unlockedLevel: String(STUCK_LEVEL),
    playerStats: JSON.stringify({
      v: 1, since: 1, shots: 9, playMs: 9, seq: 1, modes: {},
      levels: { [STUCK_LEVEL]: { a: CFG.lossesRequired, f: CFG.lossesRequired, q: 0, t: 1 } }
    })
  };
  withStorage((storage, local) => {
    assert.equal(storage.canSkipLevel(STUCK_LEVEL), true);
    local.setItem = () => { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); };
    assert.equal(storage.skipLevel(STUCK_LEVEL), false);
    assert.equal(storage.getUnlockedLevel(), STUCK_LEVEL);
    assert.deepEqual(storage.getSkippedLevels(), []);
    assert.equal(local.getItem(SKIPPED_KEY), null);
  }, stuck);
});

test('skips follow the unlocked level of a backup, not its coins or stars', () => {
  const restore = (fields, local) => {
    const text = JSON.stringify({
      format: gameConfig.storage.progressBackup.format,
      version: gameConfig.storage.progressBackup.version,
      fields
    });
    importProgress(local, gameConfig.storage, parseProgress(text, gameConfig.storage));
    return local.getItem(SKIPPED_KEY);
  };
  withStorage((storage, local) => {
    assert.equal(restore({ unlockedLevel: '5', skippedLevels: '[1,2,3]' }, local), '[1,2,3]');
    assert.equal(restore({ coins: '10', levelStats: '{}' }, local), '[1,2,3]', 'no unlocked level: kept');
    assert.equal(restore({ unlockedLevel: '5' }, local), null);
  });
});
