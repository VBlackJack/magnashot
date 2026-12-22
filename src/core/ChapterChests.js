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
 * Pure rules of the campaign chapter chests. A chapter holds one chest per configured star
 * threshold; a chest is locked below it, ready at or above it, and opened once claimed.
 *
 * The stored object is { v, claimed: { "<first level id of the chapter>": bitmask } }, one bit
 * per chest. Chapters are keyed by their first level, never by their position in the list.
 * `cfg` is the `chapterChests` config section.
 */

const CHEST_STATE_VERSION = 1;
const CHAPTER_KEY_PATTERN = /^[1-9]\d*$/;

export const CHEST_STATUS = Object.freeze({ LOCKED: 'locked', READY: 'ready', OPENED: 'opened' });

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const chestBit = (index) => 1 << index;

/** Star thresholds of a chapter, by its kind. */
export function chestThresholds(chapter, cfg) {
  return chapter.isTutorial ? cfg.thresholds.tutorial : cfg.thresholds.standard;
}

/** Validates an untrusted stored value: unknown keys, shapes and bits are dropped. */
export function normalizeChestState(raw, cfg) {
  const claimed = {};
  if (isRecord(raw) && raw.v === CHEST_STATE_VERSION && isRecord(raw.claimed)) {
    const allBits = chestBit(cfg.rewards.length) - 1;
    for (const [key, mask] of Object.entries(raw.claimed)) {
      if (CHAPTER_KEY_PATTERN.test(key) && Number.isInteger(mask) && mask > 0 && mask <= allBits) {
        claimed[key] = mask;
      }
    }
  }
  return { v: CHEST_STATE_VERSION, claimed };
}

/** Stars won in a chapter, each level counting at most maxStars. */
function countChapterStars(chapter, levelStats, maxStars) {
  let stars = 0;
  for (let id = chapter.firstId; id <= chapter.lastId; id++) {
    stars += Math.max(0, Math.min(maxStars, Number(levelStats?.[id]?.stars) || 0));
  }
  return stars;
}

function chestStatus(isClaimed, stars, threshold) {
  if (isClaimed) {
    return CHEST_STATUS.OPENED;
  }
  return stars >= threshold ? CHEST_STATUS.READY : CHEST_STATUS.LOCKED;
}

/**
 * @param {{firstId: number, lastId: number, isTutorial: boolean}} chapter - Catalog chapter.
 * @returns {{firstId: number, stars: number, maxStars: number, mastered: boolean,
 *   chests: Array<{index: number, threshold: number, reward: number, status: string}>}}
 */
export function describeChapter(chapter, levelStats, state, cfg, maxStars) {
  const stars = countChapterStars(chapter, levelStats, maxStars);
  const total = (chapter.lastId - chapter.firstId + 1) * maxStars;
  const mask = state.claimed[chapter.firstId] ?? 0;
  const chests = chestThresholds(chapter, cfg).map((threshold, index) => ({
    index,
    threshold,
    reward: cfg.rewards[index],
    status: chestStatus((mask & chestBit(index)) !== 0, stars, threshold)
  }));
  return { firstId: chapter.firstId, stars, maxStars: total, mastered: total > 0 && stars >= total, chests };
}

/** @returns {Array<{firstId: number, index: number, reward: number}>} Chests waiting to be opened. */
export function listReadyChests(chapters, levelStats, state, cfg, maxStars) {
  return chapters.flatMap((chapter) => describeChapter(chapter, levelStats, state, cfg, maxStars).chests
    .filter((chest) => chest.status === CHEST_STATUS.READY)
    .map((chest) => ({ firstId: chapter.firstId, index: chest.index, reward: chest.reward })));
}

/**
 * Marks chests as opened. A chest already marked pays nothing, so a claim is idempotent.
 * @returns {{state: object, count: number, coins: number}} A new state and what it pays.
 */
export function claimChests(state, ready) {
  const claimed = { ...state.claimed };
  let count = 0;
  let coins = 0;
  for (const { firstId, index, reward } of ready) {
    const mask = claimed[firstId] ?? 0;
    if ((mask & chestBit(index)) === 0) {
      claimed[firstId] = mask | chestBit(index);
      count += 1;
      coins += reward;
    }
  }
  return { state: { v: CHEST_STATE_VERSION, claimed }, count, coins };
}
