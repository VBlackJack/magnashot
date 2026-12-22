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
  GAME_OVER_REASONS,
  LAUNCHER_POSTURES,
  MATH_CONSTANTS,
  OBSTACLE_TYPES,
  PINBALL_ALLOWED_SPECIALS
} from '../../core/Constants.js';
import { t } from '../../core/I18n.js';
import { Ball } from '../../entities/Ball.js';
import { Obstacle } from '../../entities/Obstacle.js';
import { ModeBehavior, registerModeBehavior } from './ModeBehavior.js';
import { releaseHeldHint } from '../EngineDiscovery.js';
import { reportBountyEvent } from '../Bounties.js';

const STEPS_PER_SECOND = 60;
const STUCK_PEG_HIT_LIMIT = 5;
const CORE_HALO_RADIUS_OFFSET = 5;
const LIT_HALO_RADIUS_OFFSET = 3;
const CORE_HALO_LINE_WIDTH = 2.5;
const LIT_HALO_LINE_WIDTH = 3;
const BUCKET_CORNER_RADIUS = 8;
const BUCKET_GLOW_ALPHA = 0.32;
const BUCKET_SHOCKWAVE_RADIUS_FACTOR = 0.7;
const CORE_PULSE_SPEED = 0.005;
const CORE_PULSE_MIN_ALPHA = 0.65;
const CORE_PULSE_AMP_ALPHA = 0.3;
const STALL_NUDGE_VY = 0.35;
const MAX_PLACEMENT_ATTEMPTS = 80;
const BUMPER_Y_FRACTION = 0.52;
const PEG_LAYOUT_PATTERN_COUNT = 3;
const DIAMOND_ROW_COUNTS = Object.freeze([3, 5, 7, 5, 3]);
const CHANNEL_COLS = 5;
const CHANNEL_ROWS = 5;

function canPlacePegAt(cand, cfg, world, positions, minX, maxX) {
  if (cand.x < minX || cand.x > maxX || cand.y < cfg.pegFieldTopY || cand.y > cfg.pegFieldBottomY) {
    return false;
  }
  for (const obs of world.obstacles) {
    if (Math.hypot(cand.x - obs.x, cand.y - obs.y) < obs.radius + cfg.pegRadius + 22) {
      return false;
    }
  }
  for (const existing of positions) {
    if (Math.hypot(cand.x - existing.x, cand.y - existing.y) < cfg.pegMinSpacing) {
      return false;
    }
  }
  return true;
}

function collectPatternPegs(patternIndex, totalPegs, cfg, world, width, positions) {
  const minX = cfg.pegFieldMarginX;
  const maxX = width - cfg.pegFieldMarginX;
  const centerX = width * MATH_CONSTANTS.HALF;
  const spanX = maxX - minX;
  const spanY = cfg.pegFieldBottomY - cfg.pegFieldTopY;
  const tryPush = (cand) => {
    if (positions.length < totalPegs && canPlacePegAt(cand, cfg, world, positions, minX, maxX)) {
      positions.push(cand);
    }
  };
  if (patternIndex === 1) {
    const stepY = spanY / Math.max(1, DIAMOND_ROW_COUNTS.length - 1);
    const maxCols = Math.max(...DIAMOND_ROW_COUNTS);
    const colSpacing = Math.max(cfg.pegMinSpacing, spanX / Math.max(1, maxCols - 1));
    for (let r = 0; r < DIAMOND_ROW_COUNTS.length; r++) {
      const count = DIAMOND_ROW_COUNTS[r];
      const py = cfg.pegFieldTopY + r * stepY;
      const half = (count - 1) * MATH_CONSTANTS.HALF;
      for (let c = 0; c < count; c++) {
        tryPush({ x: centerX + (c - half) * colSpacing, y: py });
      }
    }
  } else if (patternIndex === 2) {
    const stepX = spanX / Math.max(1, CHANNEL_COLS - 1);
    const stepY = spanY / Math.max(1, CHANNEL_ROWS - 1);
    for (let c = 0; c < CHANNEL_COLS; c++) {
      const stagger = (c % 2) * stepY * 0.45;
      for (let r = 0; r < CHANNEL_ROWS; r++) {
        tryPush({ x: minX + c * stepX, y: cfg.pegFieldTopY + r * stepY + stagger });
      }
    }
  }
}
const BUMPER_SPREAD_X = 118;

const PINBALL_CHROME = Object.freeze({
  ambientLiquid: true,
  collectorBins: false,
  dangerZone: false,
  aimLine: true
});

export class PinballBehavior extends ModeBehavior {
  constructor() {
    super(GAME_MODES.PINBALL);
  }

  getLauncherSpec(engine) {
    const cfg = engine.modesConfig.pinball;
    return {
      x: cfg.launcherX,
      y: cfg.launcherY,
      posture: LAUNCHER_POSTURES.DOWNWARD,
      minAngle: cfg.minAimAngleRad,
      maxAngle: cfg.maxAimAngleRad,
      defaultAngle: cfg.defaultAimAngleRad,
      nextOffsetX: cfg.nextOffsetX,
      nextOffsetY: cfg.nextOffsetY,
      compactQueue: false,
      cancelOffset: cfg.cancelAboveOffset,
      cancelRadius: 0
    };
  }

  getRenderChrome() {
    return PINBALL_CHROME;
  }

  getInputHintKey(key) {
    return key === 'modals.pause.instructions.cancel' ? 'modals.pause.instructions.pinballCancel' : key;
  }

  offersSpecialBalls() {
    return true;
  }

  isSpecialTypeAllowed(type) {
    return PINBALL_ALLOWED_SPECIALS.includes(type);
  }

  isTiltLocked() {
    return true;
  }

  setupMode(engine, options = {}) {
    const cfg = engine.modesConfig.pinball;
    const startStage = Math.max(1, Math.floor(Number(options.stage) || 1));
    engine.pinballStage = startStage;
    engine.waveCount = startStage;
    engine.shotsRemaining = cfg.startingShots + engine.getStartingShotsBonus();
    engine.activePalette = engine.ballsConfig.standardColors.slice(0, 4).map((c) => c.id);

    engine.modeState = {
      bucketX: cfg.launcherX,
      bucketDir: 1,
      corePegsRemaining: 0,
      corePegsTotal: 0,
      flightElapsedSec: 0,
      stallElapsedSec: 0
    };

    this.buildStageBoard(engine, startStage);
  }

  configureWorldHooks(engine) {
    const cfg = engine.modesConfig.pinball;
    const world = engine.physicsWorld;
    world.skipClusterStep = true;
    world.disableBounceCap = true;
    world.projectileGravity = cfg.projectileGravityPerStep;
    world.projectileLaunchSpeedOverride = cfg.launchSpeed;
    world.aimReflectOnBallHit = true;
    world.aimBallRestitution = cfg.pegRestitution;
    world.customProjectileStep = (projectile, dt, callbacks) =>
      this.stepPinballProjectile(engine, projectile, dt, callbacks);
  }

  /** Collector bucket width scaled by the player's effective collectorMagnet upgrade rank. */
  getEffectiveBucketWidth(engine) {
    const cfg = engine.modesConfig.pinball;
    const lvl = engine.getEffectiveUpgradeLevel?.('collectorMagnet') || 0;
    return cfg.bucketWidth + lvl * (cfg.bucketWidthPerLevel || 0);
  }

  buildStageBoard(engine, stage, { keepDroppingBalls = false } = {}) {
    const cfg = engine.modesConfig.pinball;
    const world = engine.physicsWorld;
    world.clear({ keepDroppingBalls });
    this.configureWorldHooks(engine);

    const paletteSize = Math.min(
      engine.ballsConfig.standardColors.length,
      4 + Math.floor((stage - 1) / 2)
    );
    engine.activePalette = engine.ballsConfig.standardColors.slice(0, paletteSize).map((c) => c.id);

    if (stage >= cfg.bumperStartStage) {
      const bumperCount = Math.min(cfg.maxBumpers, 1 + Math.floor((stage - cfg.bumperStartStage) / 2));
      const centerY = cfg.pegFieldTopY + (cfg.pegFieldBottomY - cfg.pegFieldTopY) * BUMPER_Y_FRACTION;
      const centerX = engine.gameConfig.canvas.logicalWidth * MATH_CONSTANTS.HALF;
      for (let i = 0; i < bumperCount; i++) {
        const offsetIndex = i - (bumperCount - 1) * MATH_CONSTANTS.HALF;
        const bx = centerX + offsetIndex * BUMPER_SPREAD_X;
        const by = centerY + ((i % 2) * 34 - 17);
        world.obstacles.push(
          new Obstacle({ type: OBSTACLE_TYPES.BUMPER, x: bx, y: by }, engine.obstaclesConfig)
        );
      }
    }

    const totalPegs = Math.min(cfg.maxPegCount, cfg.initialPegCount + (stage - 1) * cfg.pegsPerStage);
    const coreCount = Math.min(
      totalPegs,
      cfg.maxCorePegs,
      cfg.initialCorePegs + (stage - 1) * cfg.corePegsPerStage
    );

    const width = engine.gameConfig.canvas.logicalWidth;
    const minX = cfg.pegFieldMarginX;
    const maxX = width - cfg.pegFieldMarginX;
    const centerX = width * MATH_CONSTANTS.HALF;
    const positions = [];
    const patternIndex = (stage - 1) % PEG_LAYOUT_PATTERN_COUNT;
    if (patternIndex > 0) {
      collectPatternPegs(patternIndex, totalPegs, cfg, world, width, positions);
    }

    // Place mirrored pairs + center column pegs so every Pinball stage reads cleanly like an arcade table.
    let attempts = 0;
    while (positions.length < totalPegs && attempts < MAX_PLACEMENT_ATTEMPTS) {
      attempts++;
      const py = cfg.pegFieldTopY + engine.random() * (cfg.pegFieldBottomY - cfg.pegFieldTopY);
      const isCenter = totalPegs - positions.length === 1 || engine.random() < 0.2;
      const px = isCenter
        ? centerX
        : centerX + (cfg.pegMinSpacing * 0.6 + engine.random() * (maxX - centerX - cfg.pegMinSpacing * 0.6));

      const candidates = isCenter ? [{ x: centerX, y: py }] : [
        { x: px, y: py },
        { x: width - px, y: py }
      ];

      const valid = candidates.every((cand) => canPlacePegAt(cand, cfg, world, positions, minX, maxX));

      if (valid) {
        for (const cand of candidates) {
          if (positions.length < totalPegs) {
            positions.push(cand);
          }
        }
      }
    }

    // Deterministically pick Core Peg indices across the placed pegs.
    const indices = positions.map((_, idx) => idx);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(engine.random() * (i + 1));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }
    const coreIndices = new Set(indices.slice(0, coreCount));

    positions.forEach((pos, idx) => {
      const colorId = engine.activePalette[idx % engine.activePalette.length];
      const peg = new Ball({
        x: pos.x,
        y: pos.y,
        radius: cfg.pegRadius,
        colorId,
        isAnchor: true
      });
      peg.pinballCore = coreIndices.has(idx);
      peg.pinballLit = false;
      peg.pinballHits = 0;
      peg.pinballCooldown = 0;
      world.addBall(peg);
    });

    this.recountCorePegs(engine);
  }

  recountCorePegs(engine) {
    let remaining = 0;
    for (const b of engine.physicsWorld.balls) {
      if (b.pinballCore && !b.pinballLit) {
        remaining++;
      }
    }
    if (engine.modeState) {
      engine.modeState.corePegsRemaining = remaining;
      if (engine.modeState.corePegsTotal < remaining) {
        engine.modeState.corePegsTotal = remaining;
      }
    }
    return remaining;
  }

  onPolarityFlipped(engine) {
    const projectile = engine.physicsWorld.projectile;
    if (projectile) {
      projectile.isPolarityFlipped = engine.isPolarityFlipped;
      engine.particleSystem.spawnShockwave(
        projectile.x,
        projectile.y,
        engine.gameConfig.theme.overchargePopupColor,
        projectile.radius * 2.2
      );
    }
  }

  onBeforePhysicsStep(engine, dtSec) {
    if (!engine.isRunPlaying() || !engine.modeState) {
      return;
    }
    const cfg = engine.modesConfig.pinball;
    const halfBucketW = this.getEffectiveBucketWidth(engine) * MATH_CONSTANTS.HALF;
    const minX = cfg.bucketMarginX + halfBucketW;
    const maxX = engine.gameConfig.canvas.logicalWidth - cfg.bucketMarginX - halfBucketW;
    if (minX >= maxX) {
      engine.modeState.bucketX = engine.gameConfig.canvas.logicalWidth * MATH_CONSTANTS.HALF;
      return;
    }
    let nextX = engine.modeState.bucketX + engine.modeState.bucketDir * cfg.bucketSpeed * dtSec;
    if (nextX >= maxX) {
      nextX = maxX;
      engine.modeState.bucketDir = -1;
    } else if (nextX <= minX) {
      nextX = minX;
      engine.modeState.bucketDir = 1;
    }
    engine.modeState.bucketX = nextX;
  }

  lightPeg(engine, peg) {
    if (peg.pinballLit) {
      return;
    }
    const cfg = engine.modesConfig.pinball;
    const scoring = engine.gameConfig.scoring;
    peg.pinballLit = true;
    peg.impactScale = 1.25;

    engine.combo = Math.min(engine.combo + scoring.comboIncrement, scoring.maxComboMultiplier);
    engine.maxComboInRound = Math.max(engine.maxComboInRound, engine.combo);

    const basePts = peg.pinballCore ? cfg.corePegPoints : cfg.pegHitPoints;
    const pts = basePts * Math.max(1, engine.combo);
    engine.addScore(pts);
    engine.addOvercharge(scoring.overchargePerMatchedBall);
    if (cfg.comboMilestoneEvery > 0 && engine.combo >= cfg.comboMilestoneEvery && engine.combo % cfg.comboMilestoneEvery === 0) {
      const charge = cfg.comboOverchargeBonus || 0;
      if (charge > 0) {
        engine.addOvercharge(charge);
      }
      engine.particleSystem.spawnFloatingText(
        peg.x,
        peg.y + engine.gameConfig.canvas.floatingTextOffsetY,
        t('gameplay.feedback.pinball.comboMilestone', { combo: engine.combo, charge }),
        engine.gameConfig.theme.overchargePopupColor
      );
    }
    engine.audioManager.playEffect('match', engine.combo);
    if (peg.pinballCore) {
      reportBountyEvent(engine, 'pinball_core_lit', 1);
    }

    const palette = engine.ballsConfig.standardColors.find((c) => c.id === peg.colorId);
    const burstColor = peg.pinballCore
      ? engine.gameConfig.theme.coinPopupColor
      : (palette ? palette.highlight : engine.gameConfig.theme.bounceParticleColor);
    engine.particleSystem.spawnBurst(
      peg.x,
      peg.y,
      burstColor,
      engine.gameConfig.juice.bounceBurstCount,
      engine.gameConfig.juice.bounceBurstSpeed
    );

    const remainingCores = this.recountCorePegs(engine);
    if (peg.pinballCore && remainingCores === 0) {
      const slowMo = engine.gameConfig.juice.slowMotion;
      engine.triggerSpecialSlowMo(36, slowMo.timeScale, engine.gameConfig.theme.coinPopupColor);
      engine.particleSystem.spawnShockwave(
        peg.x,
        peg.y,
        engine.gameConfig.theme.coinPopupColor,
        peg.radius * 4
      );
    }

    engine.storageManager?.recordAchievementProgress?.({ maxCombo: engine.combo });
    engine.unlockAchievementTiers('comboMaster', engine.combo);
  }

  stepPinballProjectile(engine, p, dt, callbacks) {
    const cfg = engine.modesConfig.pinball;
    const world = engine.physicsWorld;
    const dtSec = dt / STEPS_PER_SECOND;
    const state = engine.modeState;

    if (state) {
      state.flightElapsedSec = (state.flightElapsedSec || 0) + dtSec;
      const speedPerSec = Math.hypot(p.vx, p.vy) * STEPS_PER_SECOND;
      if (speedPerSec < cfg.stallSpeedThreshold) {
        state.stallElapsedSec = (state.stallElapsedSec || 0) + dtSec;
        if (state.stallElapsedSec >= cfg.stallMaxSeconds) {
          p.vy += STALL_NUDGE_VY;
          state.stallElapsedSec = 0;
        }
      } else {
        state.stallElapsedSec = 0;
      }
    }

    for (let i = world.balls.length - 1; i >= 0; i--) {
      const peg = world.balls[i];
      if (peg.pinballCooldown > 0) {
        peg.pinballCooldown = Math.max(0, peg.pinballCooldown - dtSec);
      }
      if (peg.impactScale > 1) {
        peg.impactScale = Math.max(1, peg.impactScale - dt * 0.04);
      }
      const dx = p.x - peg.x;
      const dy = p.y - peg.y;
      const minDist = p.radius + peg.radius;
      if (dx * dx + dy * dy >= minDist * minDist) {
        continue;
      }

      if (p.specialType) {
        world.projectile = null;
        p.isProjectile = false;
        this.detonateSpecialOnPeg(engine, p);
        return true;
      }

      const n = world.writeSeparationNormal(dx, dy, p.vx, p.vy, world.normalScratch);
      p.x = peg.x + n.x * minDist;
      p.y = peg.y + n.y * minDist;

      const dot = p.vx * n.x + p.vy * n.y;
      if (dot < 0) {
        p.vx = (p.vx - 2 * dot * n.x) * cfg.pegRestitution;
        p.vy = (p.vy - 2 * dot * n.y) * cfg.pegRestitution;
        world.clampProjectileSpeed(p);
        p.bounces++;
      }

      if (!peg.pinballLit) {
        this.lightPeg(engine, peg);
        peg.pinballCooldown = cfg.pegHitCooldownSec;
      } else if (peg.pinballCooldown <= 0) {
        peg.pinballCooldown = cfg.pegHitCooldownSec;
        peg.pinballHits = (peg.pinballHits || 0) + 1;
        callbacks?.onBounce?.(p.x, p.y);
        if (peg.pinballHits >= STUCK_PEG_HIT_LIMIT) {
          const palette = engine.ballsConfig.standardColors.find((c) => c.id === peg.colorId);
          engine.destroyClusterBall(
            peg,
            palette ? palette.highlight : engine.gameConfig.theme.bounceParticleColor,
            true
          );
        }
      }
    }

    // Check Magnetic Collector Bucket catch at bottom
    const bucketX = state ? state.bucketX : cfg.launcherX;
    const bucketY = this.resolveBucketY(engine, cfg);
    const floorOutY = Math.max(cfg.floorOutY, engine.gameConfig.canvas.logicalHeight + p.radius);
    const halfBucketW = this.getEffectiveBucketWidth(engine) * MATH_CONSTANTS.HALF;
    const halfBucketH = cfg.bucketHeight * MATH_CONSTANTS.HALF;
    if (
      p.vy >= 0
      && p.y + p.radius >= bucketY - halfBucketH
      && p.y - p.radius <= bucketY + halfBucketH
      && Math.abs(p.x - bucketX) <= halfBucketW
    ) {
      world.projectile = null;
      p.isProjectile = false;
      this.refundBucketCatch(engine, bucketX, bucketY);
      this.settlePinballTurn(engine, true);
      return true;
    }

    if (
      p.y > floorOutY
      || (state && state.flightElapsedSec > cfg.maxFlightSeconds)
      || world.isFlightExhausted(p)
    ) {
      world.projectile = null;
      p.isProjectile = false;
      this.settlePinballTurn(engine, false);
      return true;
    }

    return false;
  }

  detonateSpecialOnPeg(engine, specialBall) {
    const prevOrigin = engine.detonationOrigin;
    engine.detonationOrigin = specialBall;
    const result = engine.specialController.resolveSpecialImpact(
      specialBall,
      engine.physicsWorld,
      engine.particleSystem,
      engine.audioManager,
      engine.getBlastRadiusMultiplier(),
      (target, color, ignoreArmor, count, speed) =>
        engine.destroyClusterBall(target, color, ignoreArmor, count, speed)
    );
    engine.detonationOrigin = prevOrigin;
    if (result.scoreDelta > 0) {
      engine.addScore(result.scoreDelta);
    }
    if (result.destroyed.length > 0) {
      engine.addOvercharge(result.destroyed.length * engine.gameConfig.scoring.overchargePerMatchedBall);
      if (result.slowMoFrames > 0) {
        engine.triggerSpecialSlowMo(result.slowMoFrames, result.slowMoTimeScale, result.slowMoColor);
      }
    }
    this.settlePinballTurn(engine, result.destroyed.length > 0);
  }

  refundBucketCatch(engine, bx, by) {
    const cfg = engine.modesConfig.pinball;
    const bucketW = this.getEffectiveBucketWidth(engine);
    const maxShots = Math.max(engine.shotsRemaining, cfg.maxShotsCap + engine.getStartingShotsBonus());
    engine.shotsRemaining = Math.min(maxShots, engine.shotsRemaining + 1);
    engine.addScore(cfg.bucketCatchBonus);
    const overchargeGain = engine.getCollectorOvercharge?.() || 0;
    if (overchargeGain > 0) {
      engine.addOvercharge(overchargeGain);
    }
    engine.audioManager.playEffect('pinballBucket');
    engine.particleSystem.spawnShockwave(
      bx,
      by,
      engine.gameConfig.theme.overchargePopupColor,
      bucketW * BUCKET_SHOCKWAVE_RADIUS_FACTOR
    );
    engine.particleSystem.spawnFloatingText(
      bx,
      by + engine.gameConfig.canvas.floatingTextOffsetY,
      t('gameplay.feedback.pinball.freeBall', { points: cfg.bucketCatchBonus }),
      engine.gameConfig.theme.overchargePopupColor
    );
  }

  settlePinballTurn(engine, keptMomentum) {
    releaseHeldHint(engine);
    const world = engine.physicsWorld;
    if (engine.modeState) {
      engine.modeState.flightElapsedSec = 0;
      engine.modeState.stallElapsedSec = 0;
    }

    let clearedAny = false;
    for (let i = world.balls.length - 1; i >= 0; i--) {
      const peg = world.balls[i];
      if (peg.pinballLit) {
        const palette = engine.ballsConfig.standardColors.find((c) => c.id === peg.colorId);
        const burstColor = peg.pinballCore
          ? engine.gameConfig.theme.coinPopupColor
          : (palette ? palette.highlight : engine.gameConfig.theme.bounceParticleColor);
        engine.destroyClusterBall(peg, burstColor, true);
        clearedAny = true;
      }
    }

    if (!clearedAny && !keptMomentum) {
      engine.combo = 0;
    }
    engine.settleTurnResonance(clearedAny || keptMomentum);

    const remainingCores = this.recountCorePegs(engine);
    if (remainingCores === 0) {
      this.completePinballStage(engine);
      return;
    }

    if (engine.shotsRemaining <= 0) {
      engine.triggerGameOver(GAME_OVER_REASONS.OUT_OF_SHOTS);
      return;
    }

    engine.refreshStaleLauncherColors();
    engine.updateAimFromAngle(engine.aimAngle);
    engine.saveRunSnapshot();
    engine.notifyUI();
  }

  onAnvilSettled(engine, madeMatch) {
    this.settlePinballTurn(engine, madeMatch);
  }

  completePinballStage(engine) {
    const cfg = engine.modesConfig.pinball;
    const clearedStage = engine.pinballStage;

    // Clear remaining non-core pegs as celebration bonus
    engine.releaseRemainingBoardAsAvalanche();

    const bonus = cfg.stageClearBonusBase * clearedStage + engine.shotsRemaining * cfg.stageClearShotBonus;
    engine.addScore(bonus);
    engine.awardRunCoins(cfg.stageClearCoinBonus || 0);
    engine.audioManager.playEffect('victory');
    engine.particleSystem.spawnFloatingText(
      engine.gameConfig.canvas.logicalWidth * MATH_CONSTANTS.HALF,
      engine.gameConfig.canvas.logicalHeight * MATH_CONSTANTS.HALF,
      t('gameplay.feedback.pinball.stageCleared', { points: bonus }),
      engine.gameConfig.theme.victoryPopupColor
    );

    engine.pinballStage = clearedStage + 1;
    engine.waveCount = engine.pinballStage;
    const baseStart = cfg.startingShots + engine.getStartingShotsBonus();
    const maxShots = cfg.maxShotsCap + engine.getStartingShotsBonus();
    engine.shotsRemaining = Math.min(
      maxShots,
      Math.max(baseStart, engine.shotsRemaining + cfg.stageRefillShots)
    );
    engine.combo = 0;

    this.buildStageBoard(engine, engine.pinballStage, { keepDroppingBalls: true });
    engine.refreshStaleLauncherColors();
    engine.unlockAchievementTiers('pinballStages', engine.pinballStage);
    engine.persistRunHighScore();
    engine.updateAimFromAngle(engine.aimAngle);
    engine.saveRunSnapshot({ force: true });
    engine.notifyUI({ pinballStageCleared: clearedStage });
  }

  evaluateBoardState(engine) {
    if (!engine.isRunPlaying() || engine.physicsWorld.projectile) {
      return true;
    }
    const remaining = this.recountCorePegs(engine);
    if (remaining === 0) {
      this.completePinballStage(engine);
    } else if (engine.shotsRemaining <= 0) {
      engine.triggerGameOver(GAME_OVER_REASONS.OUT_OF_SHOTS);
    }
    return true;
  }

  serializeModeState(engine) {
    const state = engine.modeState || {};
    return {
      bucketX: state.bucketX ?? engine.modesConfig.pinball.launcherX,
      bucketDir: state.bucketDir ?? 1,
      coreFlags: engine.physicsWorld.balls.map((b) => (b.pinballCore ? 1 : 0))
    };
  }

  validateModeState(rawState) {
    return Boolean(
      rawState
      && typeof rawState === 'object'
      && Number.isFinite(rawState.bucketX)
      && (rawState.bucketDir === 1 || rawState.bucketDir === -1)
      && Array.isArray(rawState.coreFlags)
    );
  }

  restoreModeState(engine, rawState) {
    this.configureWorldHooks(engine);
    const balls = engine.physicsWorld.balls;
    for (let i = 0; i < balls.length; i++) {
      balls[i].pinballCore = rawState.coreFlags[i] === 1;
      balls[i].pinballLit = false;
      balls[i].pinballHits = 0;
      balls[i].pinballCooldown = 0;
    }
    engine.modeState = {
      bucketX: rawState.bucketX,
      bucketDir: rawState.bucketDir,
      corePegsRemaining: 0,
      corePegsTotal: 0,
      flightElapsedSec: 0,
      stallElapsedSec: 0
    };
    this.recountCorePegs(engine);
  }

  /** Keeps the catch bucket near the bottom edge when portrait height adapts beyond 820 px. */
  resolveBucketY(engine, cfg) {
    const canvasCfg = engine.gameConfig?.canvas;
    const adaptiveY = Number.isFinite(canvasCfg?.logicalHeight) && Number.isFinite(canvasCfg?.launcherBottomOffset)
      ? canvasCfg.logicalHeight - canvasCfg.launcherBottomOffset
      : cfg.bucketY;
    return Math.max(cfg.bucketY, adaptiveY);
  }

  drawOverlay(ctx, engine, renderer, theme, now) {
    const cfg = engine.modesConfig.pinball;
    const pulse = CORE_PULSE_MIN_ALPHA
      + (engine.isReducedMotion ? 0 : Math.sin(now * CORE_PULSE_SPEED) * CORE_PULSE_AMP_ALPHA);

    ctx.save();
    for (const peg of engine.physicsWorld.balls) {
      if (peg.pinballCore) {
        ctx.strokeStyle = theme.coinPopupColor;
        ctx.globalAlpha = peg.pinballLit ? 1 : pulse;
        ctx.lineWidth = CORE_HALO_LINE_WIDTH;
        ctx.beginPath();
        ctx.arc(peg.x, peg.y, peg.radius + CORE_HALO_RADIUS_OFFSET, 0, MATH_CONSTANTS.TWO_PI);
        ctx.stroke();
      }
      if (peg.pinballLit) {
        ctx.strokeStyle = theme.overchargePopupColor;
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = LIT_HALO_LINE_WIDTH;
        ctx.beginPath();
        ctx.arc(peg.x, peg.y, peg.radius + LIT_HALO_RADIUS_OFFSET, 0, MATH_CONSTANTS.TWO_PI);
        ctx.stroke();
      }
    }

    // Draw oscillating Magnetic Collector Bucket at the bottom
    const bucketX = engine.modeState?.bucketX ?? cfg.launcherX;
    const bucketY = this.resolveBucketY(engine, cfg);
    const bucketW = this.getEffectiveBucketWidth(engine);
    const left = bucketX - bucketW * MATH_CONSTANTS.HALF;
    const top = bucketY - cfg.bucketHeight * MATH_CONSTANTS.HALF;

    ctx.globalAlpha = BUCKET_GLOW_ALPHA;
    ctx.fillStyle = theme.overchargePopupColor;
    ctx.beginPath();
    ctx.roundRect(left, top, bucketW, cfg.bucketHeight, BUCKET_CORNER_RADIUS);
    ctx.fill();

    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = theme.overchargePopupColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
}

export const pinballBehavior = new PinballBehavior();
registerModeBehavior(GAME_MODES.PINBALL, pinballBehavior);
