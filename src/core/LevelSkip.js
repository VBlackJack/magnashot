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

/**
 * Pure rules of skipping a campaign level the player is stuck on. A skip opens the next level
 * and nothing else: the skipped level has no result until it is really cleared, so it is never
 * counted as cleared. `cfg` is the `levelSkip` config section.
 */

/** Keeps the distinct level ids of an untrusted stored list, in order. */
export function normalizeSkippedLevels(raw, lastLevelId) {
  const ids = Array.isArray(raw) ? raw.filter((id) => Number.isInteger(id) && id > 0 && id < lastLevelId) : [];
  return [...new Set(ids)];
}

/**
 * @param {{levelId: number, lastLevelId: number, unlockedLevel: number, isCleared: boolean, fails: number}} level
 * @returns {boolean} True when the player lost this level often enough, never cleared it, and
 *   the next one is still closed.
 */
export function isSkipOffered({ levelId, lastLevelId, unlockedLevel, isCleared, fails }, cfg) {
  return levelId < lastLevelId && unlockedLevel <= levelId && !isCleared && fails >= cfg.lossesRequired;
}

/**
 * Highest level cleared according to the furthest unlocked one: skipped levels that have no
 * result since are not cleared, although they unlocked the level after them.
 * @returns {number} Level id, 0 when none.
 */
export function highestClearedByUnlock(unlockedLevel, skippedLevels, levelStats) {
  const skipped = new Set(skippedLevels);
  let cleared = unlockedLevel - 1;
  while (cleared > 0 && skipped.has(cleared) && !levelStats[cleared]) {
    cleared--;
  }
  return Math.max(0, cleared);
}
