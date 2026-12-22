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

export const CONFIG_PATHS = Object.freeze({
  GAME: './configs/game.json',
  PHYSICS: './configs/physics.json',
  BALLS: './configs/balls.json',
  OBSTACLES: './configs/obstacles.json',
  LEVELS: './configs/levels.json',
  CAMPAIGN: './configs/campaign.json',
  CAMPAIGN_TUNING: './configs/campaignTuning.json',
  AUDIO: './configs/audio.json',
  FLUX: './configs/flux.json',
  FLUX_SHAPE_TUNING: './configs/fluxShapeTuning.json',
  MODES: './configs/modes.json'
});

/**
 * Configs and texts are always revalidated with the server (a cheap 304 when unchanged),
 * so a page from a new deploy never runs with the previous deploy's data.
 */
export const DATA_FETCH_OPTIONS = Object.freeze({ cache: 'no-cache' });

export const LOCALE_PATHS = Object.freeze({
  fr: './locales/fr.json',
  en: './locales/en.json'
});

export const GAME_MODES = Object.freeze({
  CAMPAIGN: 'campaign',
  ENDLESS: 'endless',
  DAILY: 'daily',
  FLUX: 'flux',
  PUZZLE: 'puzzle',
  BLITZ: 'blitz',
  BOSS_RUSH: 'boss_rush',
  CASCADE: 'cascade',
  CLASSIC: 'classic',
  VERSUS: 'versus',
  HEX_GRID: 'hex_grid',
  ORBITAL: 'orbital',
  PINBALL: 'pinball',
  CONVOY: 'convoy',
  MERGE: 'merge',
  SLINGSHOT: 'slingshot'
});

export const OBJECTIVE_TYPES = Object.freeze({
  CLEAR_ALL: 'clearAll',
  CORE_RESCUE: 'coreRescue'
});

export const DAILY_MUTATORS = Object.freeze({
  HYPER_GRAVITY: 'hyperGravity',
  TURBO_ROTORS: 'turboRotors',
  SUPER_MAGNETISM: 'superMagnetism',
  VOLATILE_CLUSTER: 'volatileCluster',
  PORTAL_MATRIX: 'portalMatrix',
  BUMPER_PINBALL: 'bumperPinball',
  CRYO_SURGE: 'cryoSurge'
});

/** Kind of each row a survival run spawns, as recorded in the engine's wave log. */
export const WAVE_TYPES = Object.freeze({
  NORMAL: 'normal',
  GOLD_RUSH: 'goldRush',
  BOSS: 'boss'
});

export const GAME_STATES = Object.freeze({
  READY: 'ready',
  PLAYING: 'playing',
  PAUSED: 'paused',
  VICTORY: 'victory',
  GAME_OVER: 'game_over'
});

/** Why a run ended in defeat; also the suffix of its `modals.gameOver.reason.*` text. */
export const GAME_OVER_REASONS = Object.freeze({
  OUT_OF_SHOTS: 'outOfShots',
  LINE_CROSSED: 'lineCrossed',
  TIME_UP: 'timeUp',
  RING_BREACHED: 'ringBreached',
  VORTEX_REACHED: 'vortexReached',
  BASIN_OVERFLOW: 'basinOverflow'
});

export const LAUNCHER_POSTURES = Object.freeze({
  UPWARD: 'upward',
  DOWNWARD: 'downward',
  OMNI_360: 'omni360',
  DROP_RAIL: 'dropRail'
});

/** How the player is currently driving the game; selects touch or mouse/keyboard hints. */
export const INPUT_MODES = Object.freeze({
  POINTER: 'pointer',
  TOUCH: 'touch',
  GAMEPAD: 'gamepad'
});

export const SPECIAL_TYPES = Object.freeze({
  BOMB: 'bomb',
  LIGHTNING: 'lightning',
  RAINBOW: 'rainbow',
  ANVIL: 'anvil',
  FREEZE: 'freeze',
  ROCKET: 'rocket',
  BRUSH: 'brush'
});

export const SPECIAL_TYPES_ORDER = Object.freeze([
  SPECIAL_TYPES.BOMB,
  SPECIAL_TYPES.LIGHTNING,
  SPECIAL_TYPES.RAINBOW,
  SPECIAL_TYPES.ANVIL,
  SPECIAL_TYPES.FREEZE,
  SPECIAL_TYPES.ROCKET,
  SPECIAL_TYPES.BRUSH
]);

export const PINBALL_ALLOWED_SPECIALS = Object.freeze([
  SPECIAL_TYPES.BOMB,
  SPECIAL_TYPES.LIGHTNING,
  SPECIAL_TYPES.ANVIL,
  SPECIAL_TYPES.ROCKET
]);

export const SLINGSHOT_ALLOWED_SPECIALS = Object.freeze([
  SPECIAL_TYPES.BOMB,
  SPECIAL_TYPES.LIGHTNING,
  SPECIAL_TYPES.RAINBOW,
  SPECIAL_TYPES.ROCKET
]);

export const BALL_STYLES = Object.freeze({
  CLASSIC: 'classic',
  CRYSTAL: 'crystal',
  NEON: 'neon',
  METALLIC: 'metallic'
});

export const BALL_STYLES_ORDER = Object.freeze([
  BALL_STYLES.CLASSIC,
  BALL_STYLES.CRYSTAL,
  BALL_STYLES.NEON,
  BALL_STYLES.METALLIC
]);

export const ARENA_THEMES = Object.freeze({
  DEEP_SPACE: 'deepSpace',
  SOLAR_FORGE: 'solarForge',
  CRYO_LAB: 'cryoLab',
  SYNTHWAVE: 'synthwave',
  WORLD: 'world'
});

export const ARENA_THEMES_ORDER = Object.freeze([
  ARENA_THEMES.WORLD,
  ARENA_THEMES.DEEP_SPACE,
  ARENA_THEMES.SOLAR_FORGE,
  ARENA_THEMES.CRYO_LAB,
  ARENA_THEMES.SYNTHWAVE
]);

export const LASER_TRAILS = Object.freeze({
  CLASSIC: 'classic',
  PLASMA: 'plasma',
  PRISM: 'prism',
  PULSE: 'pulse'
});

export const LASER_TRAILS_ORDER = Object.freeze([
  LASER_TRAILS.CLASSIC,
  LASER_TRAILS.PLASMA,
  LASER_TRAILS.PRISM,
  LASER_TRAILS.PULSE
]);

export const CLUSTER_MODIFIERS = Object.freeze({
  ARMORED: 'armored',
  DORMANT_BOMB: 'dormantBomb',
  CHAMELEON: 'chameleon',
  COIN_CORE: 'coinCore',
  BOSS_CORE: 'bossCore',
  MAGNETAR: 'magnetar',
  LASER_LOCK: 'laserLock',
  NEUTRAL_ANCHOR: 'neutralAnchor',
  CHAINED: 'chained',
  BUBBLE: 'bubble',
  FREEZE_CORE: 'freezeCore',
  LIGHTNING_CORE: 'lightningCore',
  PAINT_CORE: 'paintCore',
  THRUSTER: 'thruster',
  TETHER: 'tether',
  RUST: 'rust',
  RESCUE_CORE: 'rescueCore'
});

export const OBSTACLE_TYPES = Object.freeze({
  PIVOT: 'pivot',
  BUMPER: 'bumper',
  REPULSOR: 'repulsor',
  ATTRACTOR: 'attractor',
  BARRIER: 'barrier',
  PORTAL: 'portal',
  SINGULARITY: 'singularity',
  PLATFORM: 'platform',
  ANTIMAGNET: 'antimagnet'
});

export const OBSTACLE_TYPES_ORDER = Object.freeze([
  OBSTACLE_TYPES.PIVOT,
  OBSTACLE_TYPES.BUMPER,
  OBSTACLE_TYPES.REPULSOR,
  OBSTACLE_TYPES.ATTRACTOR,
  OBSTACLE_TYPES.BARRIER,
  OBSTACLE_TYPES.PORTAL,
  OBSTACLE_TYPES.SINGULARITY,
  OBSTACLE_TYPES.PLATFORM,
  OBSTACLE_TYPES.ANTIMAGNET
]);

/**
 * Discoverable mechanics that are neither a cluster modifier nor an obstacle type: the
 * basic rules every board shows, and anchors sliding on a rail.
 */
export const BOARD_MECHANICS = Object.freeze({
  BASICS: 'basics',
  RAIL: 'rail'
});

export const LAYOUT_TYPES = Object.freeze({
  PENDULUM: 'pendulum',
  RING: 'ring',
  DUAL_RING: 'dualRing',
  HEXAGON: 'hexagon',
  SPIRAL: 'spiral',
  CROSS: 'cross',
  MASK: 'mask'
});

export const MATH_CONSTANTS = Object.freeze({
  HALF: 0.5,
  QUARTER_PI: Math.PI / 4,
  TWO_PI: Math.PI * 2,
  EPSILON: 0.0001
});

/**
 * Deterministic unit axis used to separate two bodies whose centers coincide,
 * when no velocity direction is available to derive a separation normal.
 */
export const SEPARATION_FALLBACK_AXIS = Object.freeze({
  X: 1,
  Y: 0
});

/** Flux perk ids; specs live in configs/flux.json. */
export const FLUX_PERK_IDS = Object.freeze({
  RESERVE: 'reserve',
  REFILL: 'refill',
  BLAST: 'blast',
  OVERCHARGE: 'overcharge',
  ARSENAL: 'arsenal',
  GOLDEN: 'golden',
  COMBO: 'combo',
  SALVAGE: 'salvage'
});
