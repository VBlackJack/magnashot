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
 * Pure rules of the player rank. XP is never accumulated: it is derived from the statistics the
 * game already stores, so quitting, continuing or restarting a run cannot pay twice.
 *
 * The stored object is { v, base, paid }: `base` credits the levels cleared before play statistics
 * existed (computed once, when the object is first written) and `paid` is the highest rank whose
 * coins were already given. `cfg` is the `playerRank` config section.
 */

const RANK_STATE_VERSION = 1;
const FIRST_RANK = 1;

const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const toCount = (value) => (Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER) : 0);

/** Shots that earn XP: never more than the play time allows, so restart loops earn nothing extra. */
export function countXpShots(shots, playMs, cfg) {
  return Math.min(toCount(shots), Math.floor(toCount(playMs) / cfg.msPerShot));
}

/** Credit of a profile that cleared levels before play statistics existed. */
export function computeLegacyBase({ levelsCleared, shots, playMs }, cfg) {
  return Math.max(0, cfg.legacyLevelXp * toCount(levelsCleared) - countXpShots(shots, playMs, cfg));
}

/**
 * @param {{base?: number, shots?: number, playMs?: number, stars?: number, achievements?: number, duelWins?: number}} inputs
 * @param {object} cfg - `playerRank` config.
 * @returns {number} Total XP.
 */
export function computeXp(inputs, cfg) {
  return toCount(inputs.base)
    + countXpShots(inputs.shots, inputs.playMs, cfg)
    + cfg.starXp * toCount(inputs.stars)
    + cfg.achievementXp * toCount(inputs.achievements)
    + cfg.duelWinXp * toCount(inputs.duelWins);
}

/** XP at which a rank starts. Going from rank r to r+1 costs firstStep + stepGrowth * (r - 1). */
export function xpForRank(rank, cfg) {
  const steps = Math.max(0, rank - FIRST_RANK);
  return steps * cfg.firstStep + (cfg.stepGrowth * steps * (steps - 1)) / 2;
}

/** @returns {number} The rank reached with this XP, between 1 and maxRank. */
export function rankForXp(xp, cfg) {
  let rank = FIRST_RANK;
  while (rank < cfg.maxRank && xp >= xpForRank(rank + 1, cfg)) {
    rank += 1;
  }
  return rank;
}

/** @returns {number} Title number of a rank, from 1 to titleCount. */
export function titleIndexForRank(rank, cfg) {
  return Math.min(cfg.titleCount, Math.floor((rank - FIRST_RANK) / cfg.ranksPerTitle) + 1);
}

/**
 * Everything the views show for an XP total.
 * @returns {{xp: number, rank: number, titleIndex: number, isMax: boolean, intoRank: number,
 *   rankCost: number, toNext: number, progress: number}} progress goes from 0 to 1 (1 at maxRank).
 */
export function describeRank(xp, cfg) {
  const total = toCount(xp);
  const rank = rankForXp(total, cfg);
  const isMax = rank >= cfg.maxRank;
  const floor = xpForRank(rank, cfg);
  const rankCost = isMax ? 0 : xpForRank(rank + 1, cfg) - floor;
  const intoRank = total - floor;
  return {
    xp: total,
    rank,
    titleIndex: titleIndexForRank(rank, cfg),
    isMax,
    intoRank,
    rankCost,
    toNext: isMax ? 0 : rankCost - intoRank,
    progress: isMax ? 1 : intoRank / rankCost
  };
}

/** The state of a profile that has no stored rank yet: nothing paid, legacy levels credited. */
export function seedRankState(inputs, cfg) {
  return { v: RANK_STATE_VERSION, base: computeLegacyBase(inputs, cfg), paid: FIRST_RANK };
}

/**
 * Validates a stored state. A damaged `base` is computed again. A damaged `paid` counts the
 * current rank as already paid: a reward may be lost, it is never given twice.
 */
export function normalizeRankState(raw, inputs, cfg) {
  const base = raw?.v === RANK_STATE_VERSION && isCount(raw.base) ? raw.base : computeLegacyBase(inputs, cfg);
  const isPaidValid = raw?.v === RANK_STATE_VERSION && isCount(raw.paid) && raw.paid >= FIRST_RANK;
  const paid = isPaidValid ? Math.min(raw.paid, cfg.maxRank) : rankForXp(computeXp({ ...inputs, base }, cfg), cfg);
  return { v: RANK_STATE_VERSION, base, paid };
}

/**
 * Coins owed for the ranks gained above the highest one already paid.
 * @returns {{state: object, ranks: number, coins: number}} A new state; the input is not changed.
 */
export function claimRankReward(state, rank, cfg) {
  const ranks = Math.max(0, rank - state.paid);
  return { state: { ...state, paid: state.paid + ranks }, ranks, coins: ranks * cfg.coinsPerRank };
}
