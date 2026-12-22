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

import { claimChests, describeChapter, listReadyChests, normalizeChestState } from './ChapterChests.js';
import { persistOrRevert } from './StorageWrite.js';

/** The chest config, storage key and validated stored state, or null when chests are not set up. */
function readChests(storage) {
  const cfg = storage.chapterChestsConfig;
  const key = storage.storageConfig?.keys?.chapterChests;
  if (!cfg || !key) {
    return null;
  }
  const state = normalizeChestState(storage.readJsonObject(key), cfg);
  return { cfg, key, state, maxStars: storage.scoringConfig.maxStars, levelStats: storage.getLevelStats() };
}

/** Chapter chest storage methods installed on StorageManager.prototype. */
export const storageChestMethods = {
  /** @returns {ReturnType<typeof describeChapter>|null} Stars and chest states of one chapter. */
  describeChapterChests(chapter) {
    const read = readChests(this);
    return read && chapter ? describeChapter(chapter, read.levelStats, read.state, read.cfg, read.maxStars) : null;
  },

  /** @returns {Array<{firstId: number, index: number, reward: number}>} Ready chests of the given chapters. */
  listReadyChests(chapters) {
    const read = readChests(this);
    return read ? listReadyChests(chapters, read.levelStats, read.state, read.cfg, read.maxStars) : [];
  },

  /**
   * Opens ready chests of the given chapters and pays them once.
   * @param {Array} chapters - Catalog chapters to look into.
   * @param {number|null} [index] - Only this chest of each chapter; every ready chest when null.
   * @returns {{count: number, coins: number, isStorageFull?: boolean}|null} What was opened;
   *   nothing when the claim mark could not be stored.
   */
  claimChapterChests(chapters, index = null) {
    const read = readChests(this);
    if (!read) {
      return null;
    }
    const ready = listReadyChests(chapters, read.levelStats, read.state, read.cfg, read.maxStars)
      .filter((chest) => index === null || chest.index === index);
    const { state, count, coins } = claimChests(read.state, ready);
    if (count > 0) {
      // The mark comes first, and coins follow only a stored one: a payment is never repeated.
      if (!persistOrRevert(this, read.key, JSON.stringify(state))) {
        return { count: 0, coins: 0, isStorageFull: true };
      }
      this.addCoins(coins);
    }
    return { count, coins };
  }
};
