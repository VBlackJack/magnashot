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

import { DAILY_REMINDER, nextDateKey, resolveDailyReminder } from '../src/core/DailyReminder.js';
import { configRegistry } from '../src/core/ConfigRegistry.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { createVersusStorageView } from '../src/core/StorageView.js';
import { applyWorldGeometry } from '../src/core/WorldGeometry.js';

const loadJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const gameConfig = applyWorldGeometry(loadJson('./configs/game.json'));
configRegistry.configs.set('game', gameConfig);
configRegistry.configs.set('levels', loadJson('./configs/levels.json'));
configRegistry.configs.set('campaign', loadJson('./configs/campaign.json'));

const { prefix, keys } = gameConfig.storage;
const TODAY = '2026-03-01';
const YESTERDAY = '2026-02-28';
const TWO_DAYS_AGO = '2026-02-27';

const withStorage = (fn, entries = {}) => {
  const previous = globalThis.localStorage;
  const data = new Map();
  const local = {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
  local.setItem(prefix + keys.schemaVersion, '9');
  for (const [name, value] of Object.entries(entries)) {
    local.setItem(prefix + keys[name], value);
  }
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });
  try {
    const storage = new StorageManager();
    storage.init();
    return fn(storage);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true, writable: true });
  }
};

const cleared = { levelStats: JSON.stringify({ 1: { stars: 1, bestScore: 1 } }), unlockedLevel: '2' };
const streakFrom = (date, extra = {}) => ({
  ...cleared, dailyStreak: '4', dailyStreakDate: date, dailyLastPlayedDate: date, ...extra
});
const reminderOf = (entries) => withStorage((storage) => storage.getDailyReminder(TODAY), entries);

test('the day after crosses months and years', () => {
  assert.equal(nextDateKey('2026-02-28'), '2026-03-01');
  assert.equal(nextDateKey('2026-12-31'), '2027-01-01');
});

test('no reminder before the first campaign clear or once the Daily is played', () => {
  const day = { hasClearedCampaign: true, playedToday: false, streak: 0, aliveTomorrow: false };
  assert.equal(resolveDailyReminder(day), DAILY_REMINDER.PENDING);
  assert.equal(resolveDailyReminder({ ...day, hasClearedCampaign: false }), DAILY_REMINDER.NONE);
  assert.equal(resolveDailyReminder({ ...day, playedToday: true }), DAILY_REMINDER.NONE);
  assert.equal(reminderOf({}), DAILY_REMINDER.NONE);
  assert.equal(reminderOf(cleared), DAILY_REMINDER.PENDING);
  assert.equal(reminderOf(streakFrom(TODAY)), DAILY_REMINDER.NONE);
});

test('the stronger reminder is for a streak that a day off would end', () => {
  // With one forgiven day in hand, missing today loses nothing; once it is used, it does.
  assert.equal(reminderOf(streakFrom(YESTERDAY)), DAILY_REMINDER.PENDING);
  assert.equal(reminderOf(streakFrom(YESTERDAY, { dailyStreakGraceDate: YESTERDAY })), DAILY_REMINDER.STREAK);
  assert.equal(reminderOf(streakFrom(TWO_DAYS_AGO)), DAILY_REMINDER.STREAK);
  assert.equal(reminderOf(streakFrom('2026-02-20')), DAILY_REMINDER.PENDING, 'a lost streak is not at stake');
});

test('a duel board has no reminder', () => {
  withStorage((storage) => {
    assert.equal(createVersusStorageView(storage).getDailyReminder(TODAY), '');
  }, cleared);
});
