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
  GAME_MODES,
  GAME_STATES,
  OBSTACLE_TYPES,
  CLUSTER_MODIFIERS,
  GAME_OVER_REASONS,
  MATH_CONSTANTS,
  WAVE_TYPES
} from '../core/Constants.js';
import { t } from '../core/I18n.js';
import { SeededRandom } from '../core/SeededRandom.js';
import { getSagSpec, getSagPhase, SAG_PHASES } from './SagMeter.js';
import { reportBountyEvent } from './Bounties.js';
import { resolveDailyPuzzleStage } from './DailyShare.js';
import { getOccupiedPlatformIndices } from './EngineTurnResolution.js';

/**
 * Stars a Puzzle attempt count allows: the fewer attempts before the first clear, the higher
 * the cap. Thresholds come from game.json puzzleStars.
 * @param {number} attempts - Attempts started on the stage up to its first clear.
 * @param {{threeStarMaxAttempts: number, twoStarMaxAttempts: number}} puzzleStars
 * @param {{minVictoryStars: number, maxStars: number}} scoring
 * @returns {number}
 */
export function attemptStars(attempts, puzzleStars, scoring) {
  if (attempts <= puzzleStars.threeStarMaxAttempts) {
    return scoring.maxStars;
  }
  if (attempts <= puzzleStars.twoStarMaxAttempts) {
    return scoring.maxStars - 1;
  }
  return scoring.minVictoryStars;
}

/**
 * Stars of a Puzzle win: the lower of the attempt cap and the score stars.
 * @param {{attempts: number, scoreStars: number, puzzleStars: Object, scoring: Object}} input
 * @returns {number}
 */
export function computePuzzleStars({ attempts, scoreStars, puzzleStars, scoring }) {
  return Math.min(attemptStars(attempts, puzzleStars, scoring), scoreStars);
}

/**
 * Next-star hint of a Puzzle win. Only a win whose attempts still allow the top star but whose
 * score misses the top threshold gets one; it targets that threshold.
 * @returns {{nextStarTarget: ?number, nextStarNumber: ?number}}
 */
export function getPuzzleNextStarHint({ attempts, score, thresholds, puzzleStars, scoring }) {
  const topThreshold = thresholds[thresholds.length - 1] ?? 0;
  const capIsTop = attemptStars(attempts, puzzleStars, scoring) >= scoring.maxStars;
  if (!capIsTop || !(topThreshold > score)) {
    return { nextStarTarget: null, nextStarNumber: null };
  }
  return {
    nextStarTarget: topThreshold,
    nextStarNumber: thresholds.filter((th) => th <= topThreshold).length
  };
}

/** Methods of GameEngine that belong to this domain, installed on its prototype. */
function relinkEndlessAnchors(engine, previousAnchors, newRowBalls) {
  if (newRowBalls.length === 0) {
    return;
  }
  const newRowIds = new Set(newRowBalls.map((b) => b.id));
  for (const oldAnchor of previousAnchors) {
    const linked = [...oldAnchor.bonds].some((neighborId) => newRowIds.has(neighborId));
    if (!linked) {
      const closest = engine.findClosestBall(oldAnchor, newRowBalls);
      if (closest) {
        engine.physicsWorld.createBond(oldAnchor, closest, false);
      }
    }
  }
  let anchoredSet = engine.physicsWorld.getAnchoredBallIds();
  for (const ball of engine.physicsWorld.balls) {
    if (!anchoredSet.has(ball.id)) {
      const closest = engine.findClosestBall(ball, newRowBalls);
      if (closest) {
        engine.physicsWorld.createBond(ball, closest, false);
        anchoredSet = engine.physicsWorld.getAnchoredBallIds();
      }
    }
  }
}

function getWaveBanner(theme, waveType) {
  if (waveType === WAVE_TYPES.BOSS) {
    return { key: 'gameplay.feedback.wave.bossWave', color: theme.bossPopupColor };
  }
  if (waveType === WAVE_TYPES.GOLD_RUSH) {
    return { key: 'gameplay.feedback.wave.goldRush', color: theme.coinPopupColor };
  }
  return { key: 'gameplay.feedback.wave.incoming', color: theme.wavePopupColor };
}

function finishVictoryState(engine, summary) {
  engine.state = GAME_STATES.VICTORY;
  if (!engine.isCustomPuzzle) {
    engine.persistRunHighScore();
    engine.recordRunOutcome('win');
  }
  engine.storageManager.clearRunSnapshot();
  engine.audioManager.playEffect('victory');
  engine.victorySummary = summary;
  engine.victoryCelebrationFrames = engine.gameConfig.victory.celebrationFrames;
  engine.particleSystem.spawnFloatingText(
    engine.gameConfig.canvas.logicalWidth * MATH_CONSTANTS.HALF,
    engine.gameConfig.canvas.logicalHeight * MATH_CONSTANTS.HALF,
    t('gameplay.feedback.victory.cleared'),
    engine.gameConfig.theme.victoryPopupColor
  );
  engine.notifyUI(engine.victorySummary);
}

function evaluateCampaignRoundEnd(engine) {
  if (!engine.isObjectiveCleared()) {
    engine.startOutOfShotsGraceIfNeeded();
    return;
  }
  engine.outOfShotsGraceFrames = 0;
  engine.releaseRemainingBoardAsAvalanche();
  engine.storageManager?.recordAchievementProgress?.({ shotsRemainingOnClear: engine.shotsRemaining });
  engine.unlockAchievementTiers('sharpshooter', engine.shotsRemaining);
  const bonus = engine.shotsRemaining * engine.gameConfig.scoring.remainingShotBonus;
  engine.addScore(bonus);
  const stars = engine.computeStars(engine.score);
  const previousStats = engine.storageManager.getLevelStats()[engine.currentLevelId] || { bestScore: 0, stars: 0 };
  const isNewRecord = previousStats.bestScore > 0 && engine.score > previousStats.bestScore;
  const nextStarTarget = engine.getStarThresholds().find((th) => th > engine.score) ?? null;
  const { newlyEarnedStars } = engine.storageManager.saveLevelResult(engine.currentLevelId, engine.score, stars);
  const earnedCoins = stars * engine.gameConfig.scoring.coinsPerVictoryStar
    + newlyEarnedStars * engine.gameConfig.scoring.firstTimeStarCoinBonus;
  engine.storageManager.addCoins(earnedCoins);
  engine.flushPendingRunCoins();
  reportBountyEvent(engine, 'campaign_level_cleared', 1);
  engine.storageManager.unlockLevel(Math.min(engine.currentLevelId + 1, engine.levelCatalog.lastId));
  engine.unlockAchievementTiers('starCollector', engine.storageManager.getTotalStars());
  finishVictoryState(engine, {
    victoryBonus: bonus,
    stars,
    earnedCoins,
    isNewRecord,
    newlyEarnedStars,
    nextStarTarget,
    nextStarNumber: nextStarTarget !== null ? stars + 1 : null,
    pointsToNextStar: nextStarTarget !== null ? Math.max(1, nextStarTarget - engine.score) : 0,
    unlockedModes: engine.storageManager.syncEarnedModeUnlocks?.() ?? []
  });
}

function evaluateCustomPuzzleVictory(engine, bonus) {
  finishVictoryState(engine, {
    victoryBonus: bonus,
    stars: 0,
    earnedCoins: 0,
    isNewRecord: false,
    isCustomPuzzle: true,
    nextStarTarget: null,
    nextStarNumber: null,
    pointsToNextStar: 0
  });
}

function awardPuzzleVictoryRewards(engine, stage, newlyEarnedStars, scoring) {
  const starCoins = newlyEarnedStars * (scoring.coinsPerVictoryStar + scoring.firstTimeStarCoinBonus);
  engine.storageManager.addCoins(starCoins);
  const todayKey = SeededRandom.getTodayDateKey();
  const dailyBonus = engine.gameConfig.dailyPuzzle?.firstClearBonusCoins || 0;
  const isDailyPuzzle = stage === resolveDailyPuzzleStage(todayKey, engine.gameConfig.puzzles?.length || 1);
  const dailyPuzzleCoins = isDailyPuzzle && engine.storageManager.claimDailyPuzzleBonus?.(todayKey, dailyBonus) ? dailyBonus : 0;
  if (dailyPuzzleCoins > 0) {
    const dailyCleared = engine.storageManager.incrementDailyPuzzlesCleared?.() || 1;
    engine.unlockAchievementTiers?.('dailyPuzzles', dailyCleared);
  }
  const clearedCount = Object.values(engine.storageManager.getPuzzleStageStats?.() || {}).filter((s) => s?.cleared).length;
  engine.unlockAchievementTiers?.('puzzleStages', clearedCount);
  engine.flushPendingRunCoins();
  reportBountyEvent(engine, 'puzzle_stage_cleared', 1);
  return starCoins + dailyPuzzleCoins;
}

function evaluatePuzzleRoundEnd(engine) {
  if (!engine.isObjectiveCleared()) {
    engine.startOutOfShotsGraceIfNeeded();
    return;
  }
  engine.outOfShotsGraceFrames = 0;
  engine.releaseRemainingBoardAsAvalanche();
  const bonus = engine.shotsRemaining * engine.gameConfig.scoring.remainingShotBonus;
  engine.addScore(bonus);
  if (engine.isCustomPuzzle) {
    evaluateCustomPuzzleVictory(engine, bonus);
    return;
  }
  const stage = engine.currentPuzzleStage;
  const previous = engine.storageManager.getPuzzleStageStats()[stage] || { bestScore: 0, stars: 0, attempts: 0 };
  const scoring = engine.gameConfig.scoring;
  const attemptsForStars = Math.max(1, previous.attempts);
  const stars = computePuzzleStars({
    attempts: attemptsForStars,
    scoreStars: engine.computeStars(engine.score),
    puzzleStars: engine.gameConfig.puzzleStars,
    scoring
  });
  const isNewRecord = previous.bestScore > 0 && engine.score > previous.bestScore;
  const { nextStarTarget, nextStarNumber } = getPuzzleNextStarHint({
    attempts: attemptsForStars,
    score: engine.score,
    thresholds: engine.getStarThresholds(),
    puzzleStars: engine.gameConfig.puzzleStars,
    scoring
  });
  const { newlyEarnedStars } = engine.storageManager.savePuzzleStageResult(stage, engine.score, stars);
  const earnedCoins = awardPuzzleVictoryRewards(engine, stage, newlyEarnedStars, scoring);
  finishVictoryState(engine, {
    victoryBonus: bonus,
    stars,
    earnedCoins,
    isNewRecord,
    nextStarTarget,
    nextStarNumber,
    pointsToNextStar: nextStarTarget !== null ? Math.max(1, nextStarTarget - engine.score) : 0
  });
}

function evaluateFluxRoundEnd(engine) {
  if (engine.magnetar && !engine.getMagnetarBall() && engine.physicsWorld.balls.length > 0) {
    // The Magnetar fell: whatever else is left of the shape goes with it and the stage is won.
    engine.releaseRemainingBoardAsAvalanche();
  }
  if (engine.physicsWorld.balls.length === 0) {
    engine.outOfShotsGraceFrames = 0;
    engine.completeFluxStage();
    return;
  }
  engine.startOutOfShotsGraceIfNeeded();
}

function advanceBossRushWave(engine) {
  if (engine.physicsWorld.projectile) {
    // The next wave would wipe the shot in flight: wait for it to land.
    engine.pendingBossRushWave = true;
    return;
  }
  engine.pendingBossRushWave = false;
  const bossRushCfg = engine.gameConfig.bossRush;
  const canvasCfg = engine.gameConfig.canvas;
  engine.releaseRemainingBoardAsAvalanche();
  const waveBonus = bossRushCfg.waveClearBonusBase * engine.bossRushWave;
  engine.addScore(waveBonus);
  engine.awardRunCoins(bossRushCfg.waveClearCoinBonus);
  reportBountyEvent(engine, 'boss_rush_wave_cleared', 1);
  engine.particleSystem.spawnFloatingText(
    canvasCfg.logicalWidth * MATH_CONSTANTS.HALF,
    canvasCfg.logicalHeight * MATH_CONSTANTS.HALF,
    t('gameplay.feedback.bossRush.waveCleared', { points: waveBonus }),
    engine.gameConfig.theme.victoryPopupColor
  );
  engine.bossRushWave++;
  engine.waveCount = engine.bossRushWave;
  engine.unlockAchievementTiers('bossRushWaves', engine.bossRushWave);
  engine.persistRunHighScore();
  engine.spawnBossRushWave();
  engine.refreshStaleLauncherColors();
  engine.refreshDiscovery();
  engine.saveRunSnapshot({ force: true });
  engine.notifyUI();
}

function evaluateBossRushRoundEnd(engine) {
  const bossBall = engine.getBossBall();
  if (!bossBall) {
    advanceBossRushWave(engine);
    return;
  }
  if (engine.physicsWorld.balls.length === 1 && !engine.magnetar) {
    const bossRushCfg = engine.gameConfig.bossRush;
    const r = engine.physicsConfig.ball.radius;
    const centralPivot = engine.physicsWorld.obstacles.find((o) => o.type === OBSTACLE_TYPES.PIVOT) || null;
    engine.spawnConcentricRings(
      bossBall.x,
      bossBall.y,
      [{ radius: r * bossRushCfg.innerRingRadiusFactor, count: bossRushCfg.innerRingCount }],
      centralPivot,
      engine.gameConfig.endless.modifierWeights
    );
    for (const ball of engine.physicsWorld.balls) {
      if (ball.id !== bossBall.id) {
        engine.physicsWorld.createBond(bossBall, ball, false);
      }
    }
    engine.physicsWorld.rebuildInitialBonds();
    engine.refreshStaleLauncherColors();
  }
}

function evaluateCascadeRoundEnd(engine) {
  if (engine.physicsWorld.balls.length > 0) {
    return;
  }
  const cascadeCfg = engine.gameConfig.cascade;
  engine.cascadeWave++;
  engine.waveCount = engine.cascadeWave;
  engine.cascadeTurnsUntilDrop = cascadeCfg.shotsBeforeDrop;
  for (let row = 0; row < cascadeCfg.initialDropRows; row++) {
    engine.spawnCascadeDropWave(0);
  }
  engine.cascadeOccupiedPlatforms = getOccupiedPlatformIndices(engine.physicsWorld);
  engine.refreshStaleLauncherColors();
  engine.particleSystem.spawnFloatingText(
    engine.gameConfig.canvas.logicalWidth * MATH_CONSTANTS.HALF,
    cascadeCfg.startY + engine.gameConfig.canvas.wavePopupOffsetY,
    t('gameplay.feedback.wave.incoming'),
    engine.gameConfig.theme.wavePopupColor
  );
  engine.saveRunSnapshot();
  engine.notifyUI();
}

const HIGH_SCORE_GETTERS = Object.freeze({
  [GAME_MODES.ENDLESS]: 'getEndlessHighScore',
  [GAME_MODES.BLITZ]: 'getBlitzHighScore',
  [GAME_MODES.BOSS_RUSH]: 'getBossRushHighScore',
  [GAME_MODES.CASCADE]: 'getCascadeHighScore',
  [GAME_MODES.PUZZLE]: 'getPuzzleHighScore',
  [GAME_MODES.CLASSIC]: 'getClassicHighScore',
  [GAME_MODES.HEX_GRID]: 'getHexGridHighScore',
  [GAME_MODES.ORBITAL]: 'getOrbitalHighScore',
  [GAME_MODES.PINBALL]: 'getPinballHighScore',
  [GAME_MODES.CONVOY]: 'getConvoyHighScore',
  [GAME_MODES.MERGE]: 'getMergeHighScore',
  [GAME_MODES.SLINGSHOT]: 'getSlingshotHighScore'
});

function readPreviousBestScore(engine) {
  const storage = engine.storageManager;
  if (engine.mode === GAME_MODES.DAILY) {
    return storage.getDailyHighScore(engine.dailySeedKey || SeededRandom.getTodayDateKey());
  }
  if (engine.mode === GAME_MODES.FLUX) {
    return engine.isWeeklyFluxRun
      ? (storage.getWeeklyFluxBest?.(engine.weeklyWeekKey)?.score || 0)
      : storage.getFluxHighScore();
  }
  const getter = HIGH_SCORE_GETTERS[engine.mode];
  return getter && typeof storage[getter] === 'function' ? (storage[getter]() || 0) : 0;
}

const ROUND_END_HANDLERS = Object.freeze({
  [GAME_MODES.CAMPAIGN]: evaluateCampaignRoundEnd,
  [GAME_MODES.PUZZLE]: evaluatePuzzleRoundEnd,
  [GAME_MODES.FLUX]: evaluateFluxRoundEnd,
  [GAME_MODES.CLASSIC]: (engine) => {
    if (engine.physicsWorld.balls.length === 0 && !engine.physicsWorld.projectile) {
      engine.completeClassicStage();
    }
  },
  [GAME_MODES.BOSS_RUSH]: evaluateBossRushRoundEnd,
  [GAME_MODES.CASCADE]: evaluateCascadeRoundEnd
});

export const engineRoundFlowMethods = {
  findClosestBall(sourceBall, candidates) {
    if (!candidates || candidates.length === 0) {
      return null;
    }
    let closest = candidates[0];
    let minDist = Math.hypot(sourceBall.x - closest.x, sourceBall.y - closest.y);
    for (let i = 1; i < candidates.length; i++) {
      const d = Math.hypot(sourceBall.x - candidates[i].x, sourceBall.y - candidates[i].y);
      if (d < minDist) {
        minDist = d;
        closest = candidates[i];
      }
    }
    return closest;
  },

  /**
   * Kind of a survival wave, decided by its number alone: a boss wave wins over a gold rush.
   * @param {number} waveNumber - 1-based wave number.
   * @returns {string} One of WAVE_TYPES.
   */
  getWaveType(waveNumber) {
    const endlessCfg = this.gameConfig.endless;
    if (endlessCfg.bossWaveInterval > 0 && waveNumber % endlessCfg.bossWaveInterval === 0) {
      return WAVE_TYPES.BOSS;
    }
    if (endlessCfg.goldRushWaveInterval > 0 && waveNumber % endlessCfg.goldRushWaveInterval === 0) {
      return WAVE_TYPES.GOLD_RUSH;
    }
    return WAVE_TYPES.NORMAL;
  },

  /**
   * Moves the whole cluster (pivot obstacles and every ball) down one rigid step and strips
   * the anchor flag from the balls that held it. Fixed fixtures do not move.
   * @param {number} stepY - Vertical distance of the step.
   * @returns {object[]} The balls that were anchors before the step.
   */
  shiftClusterDown(stepY) {
    const previousAnchors = [];
    for (const obs of this.physicsWorld.obstacles) {
      if (obs.type === OBSTACLE_TYPES.PIVOT) {
        obs.baseY += stepY;
        obs.y += stepY;
        obs.prevY += stepY;
      }
    }
    for (const b of this.physicsWorld.balls) {
      if (b.pivotRef) {
        b.y += stepY;
        b.prevY += stepY;
        b.anchorY += stepY;
        continue;
      }
      if (b.isAnchor) {
        previousAnchors.push(b);
      }
      b.isAnchor = false;
      b.y += stepY;
      b.anchorY += stepY;
    }

    return previousAnchors;
  },

  /**
   * Classic sag step: the whole cluster, ceiling included, drops one step and no row is added.
   * The balls that held the ceiling keep their anchor flag at the new height.
   */
  lowerAnchorRail() {
    const endlessCfg = this.gameConfig.endless;
    const stepY = this.gameConfig.classic?.descentStepY ?? endlessCfg.descentStepY;
    const previousAnchors = this.shiftClusterDown(stepY);
    for (const anchor of previousAnchors) {
      anchor.isAnchor = true;
    }
    this.railDrops = (this.railDrops ?? 0) + 1;
    this.classicRailDropsTotal = (this.classicRailDropsTotal ?? 0) + 1;
    this.checkDangerLineBreach();
  },

  /**
   * Sag spec of the current mode, memoised: the renderer and the HUD ask every frame.
   * Rebuilt when the mode or the config sections change.
   */
  getSagSpecCached() {
    const cache = this.sagSpecCache;
    const sagCfg = this.gameConfig.sag;
    const endlessCfg = this.gameConfig.endless;
    if (cache && cache.mode === this.mode && cache.sagCfg === sagCfg && cache.endlessCfg === endlessCfg) {
      return cache.spec;
    }
    const spec = getSagSpec(this.mode, sagCfg, endlessCfg);
    this.sagSpecCache = { mode: this.mode, sagCfg, endlessCfg, spec };
    return spec;
  },

  /**
   * Read-only view of the Sag meter for the HUD and the renderer.
   * @returns {{active:boolean, level:number, size:number, phase:string, railDrops:number}}
   */
  getSagState() {
    const spec = this.getSagSpecCached();
    const railDrops = this.railDrops ?? 0;
    if (!spec) {
      return { active: false, level: 0, size: 0, phase: 'calm', railDrops };
    }
    // The meter resets the moment it fills; while the step is still easing in it reads as full.
    if ((this.railLowerFrames ?? 0) > 0) {
      return { active: true, level: spec.size, size: spec.size, phase: SAG_PHASES.FULL, railDrops };
    }
    const level = this.sagLevel ?? 0;
    return { active: true, level, size: spec.size, phase: getSagPhase(level, spec, spec.warnAt), railDrops };
  },

  spawnEndlessWave() {
    const endlessCfg = this.gameConfig.endless;
    const waveCfg = this.mode === GAME_MODES.BLITZ ? this.gameConfig.blitz : endlessCfg;
    const descentStepY = waveCfg.descentStepY ?? endlessCfg.descentStepY;
    const startY = waveCfg.startY ?? endlessCfg.startY;
    this.waveCount++;
    this.endlessRowParity = (this.endlessRowParity + 1) % 2;

    const previousAnchors = this.shiftClusterDown(descentStepY);
    const cols = waveCfg.columns ?? endlessCfg.columns;
    const waveType = this.getWaveType(this.waveCount);
    this.waveLog.push(waveType);
    let remainingGoldCores = waveType === WAVE_TYPES.GOLD_RUSH ? endlessCfg.goldRushCoinCoreCount : 0;
    let bossCorePlaced = false;

    const waveStream = this.mode === GAME_MODES.DAILY ? `${this.dailySeedKey}:wave:${this.waveCount}` : null;
    const newRowBalls = this.withScopedRandom(waveStream, () =>
      this.spawnEndlessRow(startY, this.endlessRowParity, true, (col) => {
        if (waveType === WAVE_TYPES.BOSS && !bossCorePlaced && col >= Math.floor(cols * MATH_CONSTANTS.HALF)) {
          bossCorePlaced = true;
          return CLUSTER_MODIFIERS.BOSS_CORE;
        }
        if (remainingGoldCores > 0) {
          remainingGoldCores--;
          return CLUSTER_MODIFIERS.COIN_CORE;
        }
        return this.rollEndlessModifier();
      })
    );

    this.physicsWorld.rebuildInitialBonds();
    relinkEndlessAnchors(this, previousAnchors, newRowBalls);

    if (this.mode === GAME_MODES.ENDLESS) {
      this.storageManager?.recordAchievementProgress?.({ endlessWave: this.waveCount });
    }
    if (this.isSurvivalMode()) {
      this.unlockAchievementTiers('survivorWave10', this.waveCount);
    }

    const banner = getWaveBanner(this.gameConfig.theme, waveType);
    this.particleSystem.spawnFloatingText(
      this.gameConfig.canvas.logicalWidth * MATH_CONSTANTS.HALF,
      startY + this.gameConfig.canvas.wavePopupOffsetY,
      t(banner.key),
      banner.color
    );
  },

  checkDangerLineBreach() {
    if (!this.isRunPlaying()) {
      return;
    }
    if (this.getModeBehavior().evaluateBoardState(this)) {
      return;
    }
    const dangerY = this.gameConfig.canvas.dangerLineY;
    for (const b of this.physicsWorld.balls) {
      if (!b.isDropping && b.y + b.radius >= dangerY) {
        const anchoredSet = this.physicsWorld.getAnchoredBallIds();
        if (!anchoredSet.has(b.id)) {
          this.detachAndRewardAvalanche();
          this.evaluateRoundEnd();
          this.saveRunSnapshot();
          this.notifyUI();
          return;
        }
        this.triggerGameOver(GAME_OVER_REASONS.LINE_CROSSED);
        return;
      }
    }
  },

  evaluateRoundEnd() {
    this.pendingRoundEnd = false;
    // A cleared Flux shape is paid once: later checks in the same frame see the empty
    // board of the transition, not a second clear.
    if (!this.isRunPlaying() || this.stageTransitionFrames > 0) {
      return;
    }
    if (this.getModeBehavior().evaluateBoardState(this)) {
      return;
    }
    const handler = ROUND_END_HANDLERS[this.mode];
    if (handler) {
      handler(this);
    } else if ((this.isSurvivalMode() || this.mode === GAME_MODES.BLITZ) && this.physicsWorld.balls.length === 0) {
      if (this.mode === GAME_MODES.ENDLESS) {
        reportBountyEvent(this, 'endless_wave_cleared', 1);
      }
      this.spawnEndlessWave();
    }
  },

  /**
   * With the reserve empty and nothing in flight, waits a short grace period for chain
   * reactions to clear the board before the run is lost (see update()).
   */
  startOutOfShotsGraceIfNeeded() {
    if (this.shotsRemaining <= 0 && !this.physicsWorld.projectile && this.outOfShotsGraceFrames === 0) {
      this.outOfShotsGraceFrames = this.physicsConfig.simulation.outOfShotsGraceFrames;
    }
  },

  triggerGameOver(reasonKey) {
    if (this.state === GAME_STATES.GAME_OVER || this.state === GAME_STATES.VICTORY) {
      return;
    }
    // The final board is shown where it really is: no lowering ease on the end screen.
    this.railLowerFrames = 0;
    const previousBestScore = readPreviousBestScore(this);
    // A Daily rematch persists nothing, so it never sets a record.
    const isRecordMode = this.mode !== GAME_MODES.CAMPAIGN && this.mode !== GAME_MODES.PUZZLE && !this.isDailyRematch;
    const isNewRecord = isRecordMode && previousBestScore > 0 && this.score > previousBestScore;
    this.gameOverSummary = {
      reasonKey,
      isNewRecord,
      remainingSpheres: this.physicsWorld.balls.length,
      maxCombo: this.maxComboInRound,
      earnedCoins: this.runCoinsEarned,
      nearMiss: this.computeNearMiss()
    };
    this.state = GAME_STATES.GAME_OVER;
    // The state the last shot left behind, written as a finished timeline.
    this.sampleShotTimeline(true);
    this.settleGhostDuel();
    this.persistRunHighScore();
    this.recordRunOutcome('loss');
    if (this.mode === GAME_MODES.DAILY && !this.isDailyRematch && this.hasFiredInRound) {
      reportBountyEvent(this, 'daily_run_finished', 1);
    }
    this.flushPendingRunCoins();
    this.storageManager.clearRunSnapshot();
    this.audioManager.playEffect('gameOver');
    this.noteVersusBoardLost(reasonKey);
    this.notifyUI({ gameOverReason: reasonKey });
  },

  getContinuePackSpec() {
    return this.gameConfig.scoring.continuePack;
  },

  canContinueOutOfShots() {
    return Boolean(
      this.state === GAME_STATES.GAME_OVER
      && this.usesShotBudget()
      && this.mode !== GAME_MODES.PUZZLE
      && this.gameOverSummary?.reasonKey === GAME_OVER_REASONS.OUT_OF_SHOTS
      && !this.hasUsedContinue
      && this.physicsWorld.balls.length > 0
    );
  },

  continueOutOfShots() {
    if (!this.canContinueOutOfShots()) {
      return false;
    }
    const pack = this.getContinuePackSpec();
    const coins = this.storageManager.getCoins();
    if (coins < pack.costCoins) {
      return false;
    }
    this.storageManager.setCoins(coins - pack.costCoins);
    this.hasUsedContinue = true;
    this.retractRunOutcome();
    this.retractGhostDuel();
    this.shotsRemaining = pack.shots;
    this.outOfShotsGraceFrames = 0;
    this.gameOverSummary = null;
    this.state = GAME_STATES.PLAYING;
    if (!this.currentBall) {
      this.currentBall = this.createRandomLauncherBall();
    }
    if (!this.nextBall) {
      this.nextBall = this.createRandomLauncherBall();
    }
    this.updateAimFromAngle(this.aimAngle);
    this.audioManager.playEffect('upgrade');
    this.saveRunSnapshot({ force: true });
    this.notifyUI({ continuedOutOfShots: true });
    return true;
  },

  /**
   * Star thresholds of the current level. A level that declares none gets them from its
   * starting sphere count (scoring.autoStarPointsPerBall), so a new level is playable
   * before its thresholds are tuned.
   */
  getStarThresholds() {
    if (this.mode === GAME_MODES.PUZZLE) {
      const puzzles = this.gameConfig.puzzles || [];
      const puzzleDef = puzzles[(this.currentPuzzleStage - 1) % Math.max(1, puzzles.length)];
      if (puzzleDef?.starThresholds) {
        return puzzleDef.starThresholds;
      }
    }
    const levelDef = this.levelCatalog.get(this.currentLevelId);
    if (levelDef?.starThresholds) {
      return levelDef.starThresholds;
    }
    const perBall = this.gameConfig.scoring.autoStarPointsPerBall;
    if (levelDef && perBall && this.levelStartBallCount > 0) {
      return perBall.map((points) => Math.round(points * this.levelStartBallCount));
    }
    return this.gameConfig.scoring.starThresholds;
  },

  computeStars(score) {
    const thresholds = this.getStarThresholds();
    let stars = this.gameConfig.scoring.minVictoryStars;
    for (let i = 0; i < thresholds.length; i++) {
      if (score >= thresholds[i]) {
        stars = i + 1;
      }
    }
    return Math.min(stars, this.gameConfig.scoring.maxStars);
  },
};
