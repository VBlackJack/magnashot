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

import {
  claimRankReward,
  computeXp,
  describeRank,
  normalizeRankState,
  seedRankState
} from './PlayerRank.js';

/** What XP is derived from, read from the profile. */
function readRankInputs(storage) {
  const stats = storage.getPlayerStats();
  const achievements = storage.getUnlockedAchievements();
  return {
    shots: stats.shots,
    playMs: stats.playMs,
    levelsCleared: Object.keys(storage.getLevelStats()).length,
    stars: storage.getTotalStars() + storage.getPuzzleTotalStars(),
    achievements: Object.keys(storage.achievementsConfig).filter((id) => achievements[id]).length,
    duelWins: Object.values(storage.getVersusRecords()).reduce((sum, record) => sum + record.w, 0)
  };
}

/** Reads the stored rank object, writing it when it is absent or damaged. */
function syncRankState(storage, key, cfg, inputs) {
  const raw = storage.safeGetItem(key);
  const state = raw === null
    ? seedRankState(inputs, cfg)
    : normalizeRankState(storage.readJsonObject(key), inputs, cfg);
  const text = JSON.stringify(state);
  if (text !== raw) {
    storage.safeSetItem(key, text);
  }
  return state;
}

function readRank(storage, { shots = 0, playMs = 0 } = {}) {
  const cfg = storage.playerRankConfig;
  const key = storage.storageConfig?.keys?.playerRank;
  if (!cfg || !key) {
    return null;
  }
  const stored = readRankInputs(storage);
  const state = syncRankState(storage, key, cfg, stored);
  const inputs = { ...stored, shots: stored.shots + shots, playMs: stored.playMs + playMs };
  return { cfg, key, inputs, state, view: describeRank(computeXp({ ...inputs, base: state.base }, cfg), cfg) };
}

/** Player rank storage methods installed on StorageManager.prototype. */
export const storageRankMethods = {
  /**
   * Reading a rank never writes statistics: what the run has not stored yet is passed in.
   * @param {{shots?: number, playMs?: number}} [buffered] - Shots and play time still in memory.
   * @returns {(ReturnType<typeof describeRank> & {stars: number, achievements: number,
   *   achievementTotal: number, shots: number, playMs: number})|null} The rank of the profile.
   */
  getPlayerRank(buffered) {
    const read = readRank(this, buffered);
    if (!read) {
      return null;
    }
    const { stars, achievements, shots, playMs } = read.inputs;
    return {
      ...read.view,
      stars,
      achievements,
      achievementTotal: Object.keys(this.achievementsConfig).length,
      shots,
      playMs
    };
  },

  /**
   * Pays the coins of the ranks reached since the last payment, once.
   * @returns {(ReturnType<typeof describeRank> & {ranks: number, coins: number})|null}
   */
  claimPlayerRank() {
    const read = readRank(this);
    if (!read) {
      return null;
    }
    const { state, ranks, coins } = claimRankReward(read.state, read.view.rank, read.cfg);
    let paidCoins = 0;
    if (coins > 0) {
      // The mark is written first, and coins follow only a mark that will survive a reload:
      // a payment can be lost, never repeated. A refused mark is put back, to be paid later.
      if (this.safeSetItem(read.key, JSON.stringify(state))) {
        this.addCoins(coins);
        paidCoins = coins;
      } else {
        this.safeSetItem(read.key, JSON.stringify(read.state));
      }
    }
    return { ...read.view, ranks, coins: paidCoins };
  },

  /** @returns {boolean} True the first time only: the moment to ask the browser to keep the profile. */
  claimStoragePersistRequest() {
    const key = this.storageConfig?.keys?.storagePersistAsked;
    if (!key || this.safeGetItem(key) !== null) {
      return false;
    }
    this.safeSetItem(key, 'true');
    return true;
  }
};
