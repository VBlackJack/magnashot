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

import { isSkipOffered, normalizeSkippedLevels } from './LevelSkip.js';
import { persistOrRevert } from './StorageWrite.js';

/** Skipped level storage methods installed on StorageManager.prototype. */
export const storageLevelSkipMethods = {
  /** @returns {number[]} Levels skipped at some point, whether or not they were cleared since. */
  getSkippedLevels() {
    const key = this.storageConfig?.keys?.skippedLevels;
    if (!key) {
      return [];
    }
    let parsed = null;
    try {
      parsed = JSON.parse(this.safeGetItem(key));
    } catch {
      // A damaged value holds no skip.
    }
    return normalizeSkippedLevels(parsed, this.maxCampaignLevel);
  },

  /** @returns {boolean} True when the skip of this level is on offer. */
  canSkipLevel(levelId) {
    const cfg = this.levelSkipConfig;
    if (!cfg || !this.storageConfig?.keys?.skippedLevels) {
      return false;
    }
    return isSkipOffered({
      levelId,
      lastLevelId: this.maxCampaignLevel,
      unlockedLevel: this.getUnlockedLevel(),
      isCleared: Boolean(this.getLevelStats()[levelId]),
      fails: this.getPlayerStats().levels[levelId]?.f ?? 0
    }, cfg);
  },

  /**
   * Opens the next level without any result for this one.
   * @returns {boolean} True when the level was skipped.
   */
  skipLevel(levelId) {
    if (!this.canSkipLevel(levelId)) {
      return false;
    }
    // The skip is stored before the unlock, so an unlock is never mistaken for a cleared level.
    const skipped = JSON.stringify([...this.getSkippedLevels(), levelId]);
    if (!persistOrRevert(this, this.storageConfig.keys.skippedLevels, skipped)) {
      return false;
    }
    this.unlockLevel(levelId + 1);
    return true;
  }
};
