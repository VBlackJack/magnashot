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

import { configRegistry } from '../src/core/ConfigRegistry.js';
import {
  claimRankReward,
  computeLegacyBase,
  computeXp,
  describeRank,
  normalizeRankState,
  rankForXp,
  seedRankState,
  titleIndexForRank,
  xpForRank
} from '../src/core/PlayerRank.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { createVersusStorageView } from '../src/core/StorageView.js';
import { exportProgress, importProgress, parseProgress, recoverProgressImport } from '../src/core/ProgressBackup.js';
import { GameEngine } from '../src/game/GameEngine.js';
import { uiRankMethods } from '../src/ui/UIRank.js';
import { UIManager } from '../src/ui/UIManager.js';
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

const CFG = gameConfig.playerRank;
const { prefix, keys } = gameConfig.storage;
const RANK_KEY = prefix + keys.playerRank;
const LEVELS_CLEARED = 30;
const RICH = 10_000;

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

const veteranSave = () => {
  const levels = {};
  for (let i = 1; i <= LEVELS_CLEARED; i++) {
    levels[i] = { stars: 2, bestScore: 100 };
  }
  return { levelStats: JSON.stringify(levels), unlockedLevel: String(LEVELS_CLEARED + 1) };
};

/** One shot every msPerShot of play, so every shot counts. */
const playShots = (engine, count) => {
  for (let i = 0; i < count; i++) {
    engine.countPlayTimeForStats(CFG.msPerShot);
    engine.countShotForStats();
  }
};

const clearBoard = (engine) => {
  for (const ball of [...engine.physicsWorld.balls]) {
    engine.physicsWorld.removeBall(ball);
  }
  engine.evaluateRoundEnd();
};

test('XP adds the base, the shots the play time allows, stars, achievements and duel wins', () => {
  const inputs = { base: 5, shots: 10, playMs: 4 * CFG.msPerShot, stars: 2, achievements: 1, duelWins: 3 };
  assert.equal(computeXp(inputs, CFG), 5 + 4 + 2 * CFG.starXp + CFG.achievementXp + 3 * CFG.duelWinXp);
  assert.equal(computeXp({ shots: 3, playMs: 100 * CFG.msPerShot }, CFG), 3, 'idle time alone earns nothing');
  assert.equal(computeXp({ shots: -5, playMs: Number.NaN, stars: 'x' }, CFG), 0);
});

test('the curve starts at rank 1 with no XP, grows by a fixed step and stops at the maximum', () => {
  assert.equal(xpForRank(1, CFG), 0);
  assert.equal(xpForRank(2, CFG), CFG.firstStep);
  assert.equal(xpForRank(3, CFG), 2 * CFG.firstStep + CFG.stepGrowth);
  for (const rank of [2, 7, CFG.maxRank]) {
    assert.equal(rankForXp(xpForRank(rank, CFG), CFG), rank);
    assert.equal(rankForXp(xpForRank(rank, CFG) - 1, CFG), rank - 1);
  }
  const top = describeRank(xpForRank(CFG.maxRank, CFG) * 3, CFG);
  assert.deepEqual([top.rank, top.isMax, top.progress, top.toNext], [CFG.maxRank, true, 1, 0]);
  const mid = describeRank(CFG.firstStep + 10, CFG);
  assert.deepEqual([mid.rank, mid.intoRank, mid.toNext], [2, 10, CFG.firstStep + CFG.stepGrowth - 10]);
});

test('ten titles cover the ranks, five ranks each, and both languages name them all', () => {
  assert.deepEqual([1, 5, 6, 46, CFG.maxRank].map((rank) => titleIndexForRank(rank, CFG)), [1, 1, 2, 10, 10]);
  for (const locale of ['en', 'fr']) {
    const { titles } = loadJson(`./locales/${locale}.json`).rank;
    assert.equal(Object.keys(titles).length, CFG.titleCount);
    assert.equal(new Set(Object.values(titles)).size, CFG.titleCount);
  }
});

test('the legacy base credits cleared levels, minus the shots statistics already count', () => {
  const inputs = { levelsCleared: 10, shots: 30, playMs: 30 * CFG.msPerShot };
  assert.equal(computeLegacyBase(inputs, CFG), 10 * CFG.legacyLevelXp - 30);
  assert.equal(computeLegacyBase({ levelsCleared: 1, shots: 900, playMs: 900 * CFG.msPerShot }, CFG), 0);
  assert.deepEqual(seedRankState(inputs, CFG), { v: 1, base: 10 * CFG.legacyLevelXp - 30, paid: 1 });
});

test('a damaged stored state never pays twice, a negative amount, or past the maximum', () => {
  const inputs = { levelsCleared: 20, shots: 0, playMs: 0, stars: 40 };
  const rank = rankForXp(computeXp({ ...inputs, base: 20 * CFG.legacyLevelXp }, CFG), CFG);
  assert.ok(rank > 2);
  for (const raw of [{}, null, 'x', { v: 1, base: -3, paid: 'all' }, { v: 1, base: 400, paid: -8 }, { v: 2, paid: 1 }]) {
    const state = normalizeRankState(raw, inputs, CFG);
    const claim = claimRankReward(state, rank, CFG);
    assert.equal(claim.coins, 0, JSON.stringify(raw));
    assert.ok(state.base >= 0);
  }
  assert.equal(normalizeRankState({ v: 1, base: 0, paid: 999 }, inputs, CFG).paid, CFG.maxRank);
  assert.equal(claimRankReward({ paid: 9 }, 4, CFG).coins, 0, 'a paid mark above the rank never takes coins back');
  assert.deepEqual(claimRankReward({ paid: 2 }, 5, CFG), { state: { paid: 5 }, ranks: 3, coins: 3 * CFG.coinsPerRank });
});

test('a veteran is seeded from the levels cleared and paid every rank in one lump, once', () => {
  withStorage((storage, local) => {
    const coins = storage.getCoins();
    const first = storage.claimPlayerRank();
    assert.ok(first.rank > 2);
    assert.equal(first.coins, (first.rank - 1) * CFG.coinsPerRank);
    assert.equal(storage.getCoins(), coins + first.coins);
    assert.equal(storage.claimPlayerRank().coins, 0);
    assert.equal(storage.getCoins(), coins + first.coins);
    const stored = JSON.parse(local.getItem(RANK_KEY));
    assert.deepEqual(stored, { v: 1, base: LEVELS_CLEARED * CFG.legacyLevelXp, paid: first.rank });
  }, veteranSave());
});

test('a corrupted stored value is replaced without paying the ranks again', () => {
  for (const damaged of ['not json', '[1]', '{"v":1,"base":"9","paid":null}']) {
    withStorage((storage, local) => {
      const coins = storage.getCoins();
      assert.equal(storage.claimPlayerRank().coins, 0, damaged);
      assert.equal(storage.getCoins(), coins);
      assert.equal(JSON.parse(local.getItem(RANK_KEY)).base, LEVELS_CLEARED * CFG.legacyLevelXp);
    }, { ...veteranSave(), playerRank: damaged });
  }
});

test('continuing after a game over does not pay twice', () => {
  withStorage((storage) => {
    const engine = createEngine(storage);
    engine.startCampaignLevel(1);
    playShots(engine, CFG.firstStep);
    storage.setCoins(RICH);
    engine.shotsRemaining = 0;
    engine.triggerGameOver(GAME_OVER_REASONS.OUT_OF_SHOTS);
    const first = storage.claimPlayerRank();
    assert.equal(first.coins, CFG.coinsPerRank);
    assert.equal(engine.continueOutOfShots(), true);
    engine.triggerGameOver(GAME_OVER_REASONS.LINE_CROSSED);
    const second = storage.claimPlayerRank();
    assert.equal(second.xp, first.xp);
    assert.equal(second.coins, 0);
  });
});

test('restarting in a loop earns only the shots really fired', () => {
  withStorage((storage) => {
    const engine = createEngine(storage);
    for (let i = 0; i < 5; i++) {
      engine.startCampaignLevel(1);
      playShots(engine, 2);
    }
    engine.startCampaignLevel(1);
    engine.startCampaignLevel(1);
    assert.equal(storage.getPlayerRank().xp, 10);
    assert.equal(engine.runStartXp, 10, 'a new run starts from the XP of the shots before it');
  });
});

test('a run resumed after a reload still counts from its start', () => {
  withStorage((storage) => {
    const engine = createEngine(storage);
    engine.startCampaignLevel(2);
    engine.shoot();
    engine.physicsWorld.projectile = null;
    playShots(engine, CFG.firstStep);
    engine.saveRunSnapshot({ force: true });
    engine.flushPlayerStats();
    const coins = storage.getCoins();
    const { xp } = storage.getPlayerRank();
    assert.equal(engine.runStartXp, 0);
    const reloaded = createEngine(storage);
    assert.equal(reloaded.restoreSavedRun(), true);
    assert.equal(storage.getPlayerRank().xp, xp);
    assert.equal(reloaded.runStartXp, 0, 'the XP earned before the reload is still part of the run');
    assert.ok(xp > 0);
    assert.equal(storage.getCoins(), coins);
  });
});

test('a saved run start that the profile never reached is ignored', () => {
  withStorage((storage) => {
    const engine = createEngine(storage);
    engine.startCampaignLevel(1);
    for (const saved of [undefined, null, -1, 1.5, '3', 10_000]) {
      engine.runStartXp = 40;
      engine.restoreRunStartXp(saved);
      assert.equal(engine.runStartXp, 40, String(saved));
    }
    engine.restoreRunStartXp(12);
    assert.equal(engine.runStartXp, 12);
  });
});

test('XP earned in a duel moves the start of the held run, and survives a reload', () => {
  withStorage((storage) => {
    const engine = createEngine(storage);
    engine.startCampaignLevel(2);
    engine.shoot();
    engine.physicsWorld.projectile = null;
    storage.recordVersusResult(storage.getVersusTiers()[0], true);
    engine.excludeXpFromRun(CFG.duelWinXp);
    assert.equal(engine.runStartXp, CFG.duelWinXp);
    const reloaded = createEngine(storage);
    assert.equal(reloaded.restoreSavedRun(), true);
    assert.equal(reloaded.runStartXp, CFG.duelWinXp);
  });
});

test('coins are paid only for a rank mark the storage kept, so a full storage never pays twice', () => {
  const levels = {};
  for (let i = 1; i <= 150; i++) {
    levels[i] = { stars: 3, bestScore: 100 };
  }
  const save = { levelStats: JSON.stringify(levels), coins: '5' };
  withStorage((storage, local) => {
    const set = local.setItem.bind(local);
    // A full storage: any write making the rank mark longer is refused, the others still fit.
    local.setItem = (name, value) => {
      if (name === RANK_KEY && local.data.has(name) && String(value).length > local.data.get(name).length) {
        throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      }
      set(name, value);
    };
    for (let boot = 0; boot < 3; boot++) {
      const session = new StorageManager();
      session.init();
      const claim = session.claimPlayerRank();
      assert.ok(claim.rank >= 10, 'the mark would need one more digit');
      assert.equal(claim.coins, 0);
      assert.equal(session.getCoins(), 5);
    }
    local.setItem = set;
    const session = new StorageManager();
    session.init();
    assert.ok(session.claimPlayerRank().coins > 0, 'the lump is paid once there is room');
  }, save);
});

test('the browser is asked to keep the profile only when the game runs installed, once', async () => {
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const matchMediaBefore = globalThis.matchMedia;
  let installed = false;
  let requests = 0;
  Object.defineProperty(globalThis, 'navigator', {
    value: { storage: { persist: async () => { requests += 1; } } },
    configurable: true
  });
  globalThis.matchMedia = () => ({ matches: installed });
  try {
    withStorage((storage) => {
      const ui = { storageManager: storage };
      uiRankMethods.requestPersistentStorage.call(ui);
      assert.equal(requests, 0, 'nothing is asked in a browser tab');
      installed = true;
      uiRankMethods.requestPersistentStorage.call(ui);
      uiRankMethods.requestPersistentStorage.call(ui);
      assert.equal(requests, 1);
    });
  } finally {
    Object.defineProperty(globalThis, 'navigator', navigatorBefore);
    globalThis.matchMedia = matchMediaBefore;
  }
});

test('forced colours tell the rank bar from its fill', () => {
  const css = fs.readFileSync(new URL('../styles/responsive.css', import.meta.url), 'utf8');
  const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
  assert.match(forced, /\.rank-bar,[^{}]*\{\s*border: 1px solid ButtonText;/);
  assert.match(forced, /\.rank-bar-fill,[^{}]*\{\s*background: Highlight;/);
});

test('showing a rank writes no statistics, and still counts what is buffered', () => {
  withStorage((storage, local) => {
    const statsKey = prefix + keys.playerStats;
    const engine = createEngine(storage);
    engine.startCampaignLevel(1);
    engine.countPlayTimeForStats(CFG.msPerShot);
    let shown = 0;
    const ui = {
      elements: { drawerRank: {}, statsProfileRank: {} },
      engine: {
        state: GAME_STATES.PLAYING,
        isVictoryCelebrating: () => false,
        flushPlayerStats: () => engine.flushPlayerStats(),
        getLivePlayerRank: () => {
          shown += 1;
          return null;
        }
      },
      isDrawerLayout: () => true,
      isAnyModalOpen: () => false,
      refreshModeLocks: () => {},
      getModeAccess: () => ({}),
      syncDrawerState: () => {},
      renderDrawerRank: uiRankMethods.renderDrawerRank
    };
    UIManager.prototype.openDrawer.call(ui);
    uiRankMethods.renderStatsProfile.call(ui, []);
    assert.equal(shown, 2, 'the menu and the statistics both show the live rank');
    assert.equal(local.getItem(statsKey), null, 'play time alone creates no statistics');

    engine.countShotForStats();
    engine.captureRankBaseline();
    assert.equal(engine.getLivePlayerRank().xp, 1);
    assert.equal(engine.runStartXp, 1);
    assert.equal(storage.getPlayerRank().xp, 0);
    assert.equal(local.getItem(statsKey), null);
  });
});

test('a duel board sees no rank and writes nothing', () => {
  withStorage((storage, local) => {
    const view = createVersusStorageView(storage);
    const before = new Map(local.data);
    assert.equal(view.getPlayerRank(), null);
    assert.equal(view.claimPlayerRank(), null);
    assert.equal(view.claimStoragePersistRequest(), false);
    assert.deepEqual(local.data, before);
  });
});

test('a duel won against the CPU counts, a local duel does not', () => {
  withStorage((storage) => {
    const before = storage.getPlayerRank().xp;
    storage.recordVersusLocalMatch();
    assert.equal(storage.getPlayerRank().xp, before);
    storage.recordVersusResult(storage.getVersusTiers()[0], true);
    assert.equal(storage.getPlayerRank().xp, before + CFG.duelWinXp);
  });
});

test('the storage persistence request is granted once per device', () => {
  withStorage((storage) => {
    assert.equal(storage.claimStoragePersistRequest(), true);
    assert.equal(storage.claimStoragePersistRequest(), false);
  });
});

test('a fresh profile reaches rank 2 within two campaign levels', () => {
  withStorage((storage) => {
    const engine = createEngine(storage);
    assert.equal(storage.getPlayerRank().rank, 1);
    for (const level of [1, 2]) {
      engine.startCampaignLevel(level);
      playShots(engine, 3);
      clearBoard(engine);
      assert.equal(engine.state, GAME_STATES.VICTORY);
    }
    assert.ok(storage.getPlayerRank().rank >= 2);
  });
});

const backupText = (fields) => JSON.stringify({ format: 'magnashot-progress', version: 1, fields });

const exportText = (entries) => withStorage((storage, local) => {
  storage.getPlayerRank();
  return exportProgress(local, gameConfig.storage);
}, entries);

test('a backup carries the rank object, and importing it restores it', () => {
  const text = exportText({ ...veteranSave(), coins: '30', playerRank: '{"v":1,"base":77,"paid":4}' });
  assert.equal(JSON.parse(parseProgress(text, gameConfig.storage).fields.playerRank).paid, 4);
  withStorage((storage, local) => {
    importProgress(local, gameConfig.storage, parseProgress(text, gameConfig.storage));
    assert.equal(local.getItem(RANK_KEY), '{"v":1,"base":77,"paid":4}');
  }, { playerRank: '{"v":1,"base":0,"paid":1}' });
});

test('importing a backup without the rank object clears it so it is seeded from the imported progress', () => {
  const text = backupText({ levelStats: veteranSave().levelStats, coins: '5' });
  withStorage((storage, local) => {
    importProgress(local, gameConfig.storage, parseProgress(text, gameConfig.storage));
    assert.equal(local.getItem(RANK_KEY), null);
    const reloaded = new StorageManager();
    reloaded.init();
    assert.equal(reloaded.getPlayerRank().xp, LEVELS_CLEARED * (CFG.legacyLevelXp + 2 * CFG.starXp));
  }, { playerRank: '{"v":1,"base":0,"paid":9}' });
});

test('a backup without both coins and campaign stars leaves the local rank alone', () => {
  const rank = '{"v":1,"base":0,"paid":9}';
  const partial = [
    { coins: '5' },
    { levelStats: veteranSave().levelStats },
    { coins: '5', playerRank: '{"v":1,"base":0,"paid":1}' },
    { unlockedLevel: '1' }
  ];
  for (const fields of partial) {
    withStorage((storage, local) => {
      importProgress(local, gameConfig.storage, parseProgress(backupText(fields), gameConfig.storage));
      assert.equal(local.getItem(RANK_KEY), rank, Object.keys(fields).join());
    }, { playerRank: rank });
  }
});

test('an import interrupted after the rank object was cleared restores it', () => {
  const text = backupText({ coins: '5', levelStats: '{}' });
  const rank = '{"v":1,"base":0,"paid":9}';
  withStorage((storage, local) => {
    const journal = prefix + gameConfig.storage.progressBackup.journalKey;
    const remove = local.removeItem;
    let interrupted = null;
    // The page closes when the import is about to commit (removing its journal).
    local.removeItem = (name) => {
      if (name === journal) {
        interrupted ??= new Map(local.data);
        throw new Error('closed');
      }
      remove.call(local, name);
    };
    assert.throws(() => importProgress(local, gameConfig.storage, parseProgress(text, gameConfig.storage)));
    assert.equal(interrupted.get(RANK_KEY) ?? null, null, 'the rank had been cleared when the import stopped');
    const reopened = createFakeStorage();
    for (const [name, value] of interrupted) {
      reopened.setItem(name, value);
    }
    recoverProgressImport(reopened, gameConfig.storage);
    assert.equal(reopened.getItem(RANK_KEY), rank);
  }, { playerRank: rank });
});
