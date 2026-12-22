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

import {
  CHEST_STATUS,
  chestThresholds,
  claimChests,
  describeChapter,
  listReadyChests,
  normalizeChestState
} from '../src/core/ChapterChests.js';
import { configRegistry } from '../src/core/ConfigRegistry.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { createVersusStorageView } from '../src/core/StorageView.js';
import { exportProgress, importProgress, parseProgress } from '../src/core/ProgressBackup.js';
import { LevelCatalog } from '../src/game/LevelCatalog.js';
import { applyWorldGeometry } from '../src/core/WorldGeometry.js';

const loadJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const gameConfig = applyWorldGeometry(loadJson('./configs/game.json'));
const levels = loadJson('./configs/levels.json');
const campaign = loadJson('./configs/campaign.json');
configRegistry.configs.set('game', gameConfig);
configRegistry.configs.set('levels', levels);
configRegistry.configs.set('campaign', campaign);

const CFG = gameConfig.chapterChests;
const MAX_STARS = gameConfig.scoring.maxStars;
const { prefix, keys } = gameConfig.storage;
const CHESTS_KEY = prefix + keys.chapterChests;
const chapters = new LevelCatalog({ levelsConfig: levels, campaignConfig: campaign }).listChapters();
const [tutorial, first, second] = chapters;

/** Level stats giving `stars` stars to the levels of a chapter, in order. */
function starsIn(chapter, stars, stats = {}) {
  let left = stars;
  for (let id = chapter.firstId; left > 0; id++) {
    stats[id] = { stars: Math.min(MAX_STARS, left), bestScore: 1 };
    left -= MAX_STARS;
  }
  return stats;
}

const emptyState = () => normalizeChestState(null, CFG);
const statuses = (view) => view.chests.map((chest) => chest.status);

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

test('chest thresholds follow the chapter kind and fit inside the chapter stars', () => {
  assert.deepEqual(chestThresholds(tutorial, CFG), [24, 45, 63]);
  assert.deepEqual(chestThresholds(first, CFG), [40, 75, 105]);
  assert.deepEqual(CFG.rewards, [50, 100, 150]);
  for (const chapter of chapters) {
    const total = (chapter.lastId - chapter.firstId + 1) * MAX_STARS;
    assert.ok(chestThresholds(chapter, CFG).at(-1) < total, `chapter ${chapter.index} chests sit below ${total}`);
  }
});

test('a chest is locked below its threshold, ready at it, and the chapter is mastered at the maximum', () => {
  assert.deepEqual(statuses(describeChapter(first, starsIn(first, 39), emptyState(), CFG, MAX_STARS)),
    [CHEST_STATUS.LOCKED, CHEST_STATUS.LOCKED, CHEST_STATUS.LOCKED]);
  const atSecond = describeChapter(first, starsIn(first, 75), emptyState(), CFG, MAX_STARS);
  assert.deepEqual(statuses(atSecond), [CHEST_STATUS.READY, CHEST_STATUS.READY, CHEST_STATUS.LOCKED]);
  assert.equal(atSecond.mastered, false);
  assert.equal(describeChapter(first, starsIn(first, 120), emptyState(), CFG, MAX_STARS).mastered, true);
  // Stars of another chapter never count.
  assert.equal(describeChapter(second, starsIn(first, 120), emptyState(), CFG, MAX_STARS).stars, 0);
});

test('a claim pays each chest once and is keyed by the first level of the chapter', () => {
  const stats = starsIn(second, 105, starsIn(tutorial, 45));
  const ready = listReadyChests(chapters, stats, emptyState(), CFG, MAX_STARS);
  const paid = claimChests(emptyState(), ready);
  assert.equal(paid.count, 5);
  assert.equal(paid.coins, 50 + 100 + 50 + 100 + 150);
  assert.deepEqual(Object.keys(paid.state.claimed).map(Number), [tutorial.firstId, second.firstId]);
  assert.deepEqual(claimChests(paid.state, ready), { state: paid.state, count: 0, coins: 0 });
  assert.deepEqual(listReadyChests(chapters, stats, paid.state, CFG, MAX_STARS), []);
});

test('a damaged stored value is dropped on read', () => {
  assert.deepEqual(normalizeChestState({ v: 2, claimed: { 1: 1 } }, CFG), emptyState());
  assert.deepEqual(normalizeChestState({ v: 1, claimed: [] }, CFG), emptyState());
  const raw = { v: 1, claimed: { 1: 3, 25: 8, 65: -1, 105: 1.5, nope: 1, 145: '1' } };
  assert.deepEqual(normalizeChestState(raw, CFG), { v: 1, claimed: { 1: 3 } });
});

test('storage opens one chest or all of them, adds the coins once and persists the mark', () => {
  const stats = JSON.stringify(starsIn(first, 75, starsIn(tutorial, 24)));
  withStorage((storage, local) => {
    assert.equal(storage.listReadyChests(chapters).length, 3);
    assert.deepEqual(storage.claimChapterChests([first], 1), { count: 1, coins: 100 });
    assert.equal(storage.getCoins(), 110);
    assert.deepEqual(storage.claimChapterChests([first], 1), { count: 0, coins: 0 });
    assert.deepEqual(storage.claimChapterChests(chapters), { count: 2, coins: 100 });
    assert.deepEqual(storage.claimChapterChests(chapters), { count: 0, coins: 0 });
    assert.equal(storage.getCoins(), 210);
    assert.deepEqual(JSON.parse(local.getItem(CHESTS_KEY)), { v: 1, claimed: { [tutorial.firstId]: 1, [first.firstId]: 3 } });
    assert.deepEqual(statuses(storage.describeChapterChests(first)),
      [CHEST_STATUS.OPENED, CHEST_STATUS.OPENED, CHEST_STATUS.LOCKED]);
  }, { levelStats: stats, coins: '10' });
});

test('a duel board sees no chest and opens none', () => {
  withStorage((storage) => {
    const view = createVersusStorageView(storage);
    const coins = storage.getCoins();
    assert.equal(view.describeChapterChests(first), null);
    assert.deepEqual(view.listReadyChests(chapters), []);
    assert.equal(view.claimChapterChests(chapters), null);
    assert.equal(storage.getCoins(), coins);
  }, { levelStats: JSON.stringify(starsIn(first, 120)) });
});

test('a backup carries the claims, and importing one without them clears the stored claims', () => {
  withStorage((storage, local) => {
    storage.claimChapterChests(chapters);
    const backup = exportProgress(local, gameConfig.storage);
    assert.ok(parseProgress(backup, gameConfig.storage).fields.chapterChests);

    const older = JSON.parse(backup);
    delete older.fields.chapterChests;
    older.fields.coins = '7';
    importProgress(local, gameConfig.storage, parseProgress(JSON.stringify(older), gameConfig.storage));
    assert.equal(local.getItem(CHESTS_KEY), null);
    assert.equal(local.getItem(prefix + keys.coins), '7');
  }, { levelStats: JSON.stringify(starsIn(first, 40)) });
});

test('with full storage no chest is paid, now or after a reload', () => {
  const entries = { levelStats: JSON.stringify(starsIn(tutorial, CFG.thresholds.tutorial[0])), coins: '0' };
  const previous = globalThis.localStorage;
  const local = createFakeStorage();
  local.setItem(`${prefix}${keys.schemaVersion}`, '9');
  for (const [name, value] of Object.entries(entries)) {
    local.setItem(prefix + keys[name], value);
  }
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });
  try {
    const open = () => {
      const storage = new StorageManager();
      storage.init();
      local.setItem = () => { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); };
      const result = storage.claimChapterChests([tutorial]);
      return { storage, result };
    };
    const { storage, result } = open();
    assert.deepEqual(result, { count: 0, coins: 0, isStorageFull: true });
    assert.equal(storage.getCoins(), 0);
    assert.equal(storage.listReadyChests([tutorial]).length, 1, 'the chest still waits');
    assert.equal(local.getItem(CHESTS_KEY), null);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true, writable: true });
  }
});
