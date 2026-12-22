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

import { BOARD_MECHANICS, GAME_MODES, GAME_OVER_REASONS, GAME_STATES, INPUT_MODES, MATH_CONSTANTS, SPECIAL_TYPES_ORDER } from '../core/Constants.js';
import { t, formatNumber } from '../core/I18n.js';
import { applyWorldGeometry } from '../core/WorldGeometry.js';
import { LEVEL_FORMATS } from '../game/LevelCatalog.js';

/** Percent scale of the HUD gauges (star progress, overcharge, tutorial offset, achievements). */
const FULL_PERCENT = 100;
export { FULL_PERCENT };

/** Generated level formats whose name and description say what sets them apart. */
export const LABELLED_LEVEL_FORMATS = new Set([
  LEVEL_FORMATS.TWIST,
  LEVEL_FORMATS.PRECISION,
  LEVEL_FORMATS.ARSENAL
]);

/** Theme of a generated chapter: its featured mechanic, or its pair of them. */
export function formatChapterTheme(featuredMechanics) {
  const [first, second] = featuredMechanics.map((mechanic) => t(`levels.generated.themes.${mechanic}`));
  return second ? t('levels.generated.themePair', { first, second }) : first;
}

/**
 * Display name of a campaign level: its own name when authored, else its chapter theme
 * and its place in the chapter, then its format when it is not a standard level.
 * @param {object} summary - A level summary from the level catalog.
 */
export function formatLevelName(summary) {
  if (!summary.isGenerated) {
    return t(summary.nameKey);
  }
  const name = t('levels.generated.name', {
    theme: formatChapterTheme(summary.featuredMechanics),
    index: summary.chapterLevel
  });
  if (!LABELLED_LEVEL_FORMATS.has(summary.format)) {
    return name;
  }
  const format = t(`levels.generated.formats.${summary.format}.label`, {
    mechanic: summary.twistMechanic ? t(`levels.generated.themes.${summary.twistMechanic}`) : ''
  });
  return t('levels.generated.formatName', { name, format });
}

/** Elements a modal focus trap may cycle through (inactive tabs use tabindex="-1"). */
export const MODAL_FOCUSABLE_SELECTOR =
  'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled):not([tabindex="-1"]), select:not(:disabled):not([tabindex="-1"]), textarea:not([tabindex="-1"]), [href]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

/** Ancestors that remove an element from the interactive tree. */
export const NON_INTERACTIVE_ANCESTOR_SELECTOR = '.hidden, [hidden], [inert]';

/** Marks a dialog pane read by scrolling: it takes focus and scrolls from the pad and the keyboard. */
export const SCROLL_PANE_SELECTOR = '[data-pad-scroll]';

/** The scrollable pane a tab controls, or null. */
export function scrollPaneOfTab(tab) {
  const id = tab?.getAttribute?.('aria-controls');
  const pane = id ? document.getElementById(id) : null;
  return pane?.matches?.(SCROLL_PANE_SELECTOR) ? pane : null;
}

/**
 * Scrolls a pane by a share of its visible height, or the dialog card around it where the card
 * is the one that scrolls (short screens).
 * @param {HTMLElement} pane - Focused pane.
 * @param {number} direction - 1 down, -1 up.
 * @param {number} fraction - Share of the visible height per step.
 * @returns {boolean} False when nothing could move that way.
 */
export function scrollPane(pane, direction, fraction) {
  for (const scroller of [pane, pane.closest?.('.modal-card')]) {
    if (!scroller) {
      continue;
    }
    const before = scroller.scrollTop;
    scroller.scrollTop = before + Math.sign(direction) * scroller.clientHeight * fraction;
    if (scroller.scrollTop !== before) {
      return true;
    }
  }
  return false;
}

/** Error name of a share sheet the player dismissed: not a failure, nothing to report. */
export const SHARE_ABORT_ERROR_NAME = 'AbortError';

/**
 * Media query matched once the game runs as an installed app, so the Settings install
 * entry has nothing left to offer.
 */
export const STANDALONE_DISPLAY_QUERY = '(display-mode: standalone), (display-mode: fullscreen)';

/**
 * True when the browser exposes the Fullscreen API (standard or WebKit-prefixed) and
 * allows entering fullscreen on the document root.
 * @param {object|null|undefined} doc - The document object.
 * @returns {boolean}
 */
export function isFullscreenSupported(doc) {
  if (!doc || !doc.documentElement) {
    return false;
  }
  const root = doc.documentElement;
  const canRequest =
    typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function';
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? canRequest;
  return Boolean(canRequest && enabled);
}

/**
 * @param {object|null|undefined} doc - The document object.
 * @returns {boolean} Whether the document is currently in fullscreen mode.
 */
export function isDocumentFullscreen(doc) {
  return Boolean(doc && (doc.fullscreenElement || doc.webkitFullscreenElement));
}

/**
 * True in Safari on iPhone and iPad outside the installed app. Only that browser exposes
 * `navigator.standalone`, and it never fires `beforeinstallprompt`, so the install entry
 * there is a hint naming the manual steps instead of a button.
 * @param {object|undefined} nav - The navigator object.
 * @param {boolean} matchesStandalone - Whether the standalone display mode query matches.
 * @returns {boolean}
 */
export function isIosBrowserTab(nav, matchesStandalone) {
  return Boolean(nav) && nav.standalone === false && !matchesStandalone;
}

/** Root class mirroring the in-app reduced motion setting for CSS. */
export const REDUCED_MOTION_CLASS = 'reduced-motion';

/** Root class mirroring the in-app high contrast setting, so CSS raises the HUD and menus too. */
export const HIGH_CONTRAST_CLASS = 'high-contrast';

/** Cubic ease-out of the victory score roll-up: fast at first, settling on the total. */
export const COUNT_UP_EASE_POWER = 3;

/** App shell class that slides the menu in on portrait phones. */
export const DRAWER_OPEN_CLASS = 'drawer-open';
export const VISUALLY_HIDDEN_CLASS = 'visually-hidden';
export const STAR_EARNED_CLASS = 'star-earned';
export const STAR_EMPTY_CLASS = 'star-empty';

/** Pointer types that mean a finger-like input without a keyboard at hand. */
export const TOUCH_POINTER_TYPES = new Set(['touch', 'pen']);

/** Root data attribute mirroring the current input mode for CSS. */
export const INPUT_MODE_DATASET_KEY = 'input';

/** Special ball button with no stock left: a click opens the Workshop ammo tab. */
export const EMPTY_POWERUP_CLASS = 'is-empty';

/** Mode buttons, keyed by the game mode each one starts. */
export const MODE_BUTTON_KEYS = Object.freeze({
  [GAME_MODES.CAMPAIGN]: ['btnCampaignContinue'],
  [GAME_MODES.ENDLESS]: ['btnEndless'],
  [GAME_MODES.DAILY]: ['btnDaily'],
  [GAME_MODES.CLASSIC]: ['btnModeClassic'],
  [GAME_MODES.FLUX]: ['btnFlux'],
  [GAME_MODES.PUZZLE]: ['btnModePuzzle'],
  [GAME_MODES.BLITZ]: ['btnModeBlitz'],
  [GAME_MODES.BOSS_RUSH]: ['btnModeBossRush'],
  [GAME_MODES.CASCADE]: ['btnModeCascade'],
  [GAME_MODES.HEX_GRID]: ['btnModeHexGrid'],
  [GAME_MODES.PINBALL]: ['btnModePinball'],
  [GAME_MODES.ORBITAL]: ['btnModeOrbital'],
  [GAME_MODES.CONVOY]: ['btnModeConvoy'],
  [GAME_MODES.MERGE]: ['btnModeMerge'],
  [GAME_MODES.SLINGSHOT]: ['btnModeSlingshot']
});

/** Modal texts (pause instructions, perk choice subtitle) that have one wording per input mode. */
export const MODAL_INPUT_HINTS = Object.freeze([
  { elementId: 'pause-instruction-aim', key: 'modals.pause.instructions.aim' },
  { elementId: 'pause-instruction-swap', key: 'modals.pause.instructions.swap' },
  { elementId: 'pause-instruction-cancel', key: 'modals.pause.instructions.cancel' },
  { elementId: 'pause-instruction-keyboard', key: 'modals.pause.instructions.keyboard' },
  { elementId: 'modal-flux-perk-subtitle', key: 'modals.fluxPerk.subtitle' }
]);

/** Hint keys that also have a controller wording; the others read the pointer wording on a pad. */
export const GAMEPAD_HINT_KEYS = Object.freeze([
  'modals.fluxPerk.subtitle',
  'hud.launcher.specialEquipped.unequip'
]);

/** Class that makes a control pulse (and outline, for reduced motion) while a hint points at it. */
export const DISCOVERY_PULSE_CLASS = 'discovery-pulse';

/** Prefix of a discovery pulse target that names a special-ball slot, e.g. 'special:bomb'. */
export const PULSE_SPECIAL_PREFIX = 'special:';

/** Pulse target naming the polarity button. */
export const PULSE_POLARITY_TARGET = 'polarity';

/**
 * Maps the engine's discovery pulse target to the controls that must pulse.
 * @param {string|null|undefined} target - 'polarity', 'special:<type>' or nothing.
 * @returns {{polarity: boolean, specialType: string|null}} What pulses.
 */
export function resolvePulseTargets(target) {
  if (target === PULSE_POLARITY_TARGET) {
    return { polarity: true, specialType: null };
  }
  if (typeof target === 'string' && target.startsWith(PULSE_SPECIAL_PREFIX) && target.length > PULSE_SPECIAL_PREFIX.length) {
    return { polarity: false, specialType: target.slice(PULSE_SPECIAL_PREFIX.length) };
  }
  return { polarity: false, specialType: null };
}

/** Codex sections whose entries carry a player-facing mechanic name, searched in order. */
export const MECHANIC_NAME_KEY_PREFIXES = Object.freeze([
  'modals.shop.codex.obstacles',
  'modals.shop.codex.modifiers',
  'modals.shop.codex.mechanics',
  'hud.levelIntro.mechanicNames'
]);

/**
 * Finds the player-facing name of the mechanic a level is built around.
 * @param {string|null|undefined} mechanicId - Discovery id of the featured mechanic.
 * @param {(key: string) => string} translate - The translation function.
 * @returns {string} The name, or an empty string when none is known.
 */
export function resolveMechanicName(mechanicId, translate) {
  if (!mechanicId) {
    return '';
  }
  for (const prefix of MECHANIC_NAME_KEY_PREFIXES) {
    const key = prefix === 'hud.levelIntro.mechanicNames' ? `${prefix}.${mechanicId}` : `${prefix}.${mechanicId}.name`;
    const name = translate(key);
    if (name && name !== key) {
      return name;
    }
  }
  return '';
}

/**
 * True when a mechanic name adds nothing to the level name next to it (the level is named
 * after the mechanic), so the banner leaves it out.
 * @param {string} mechanic - Player-facing mechanic name.
 * @param {string} levelName - Display name of the level.
 * @returns {boolean}
 */
export function repeatsLevelName(mechanic, levelName) {
  return levelName.toLocaleLowerCase().includes(mechanic.toLocaleLowerCase());
}

/**
 * Picks the fair-play sentence that matches the Daily rules actually in force, so the intro
 * never claims a rule the configuration leaves off.
 * @param {?{upgrades: boolean, ammo: boolean}} fairPlay - Active Daily fairness rules.
 * @returns {?string} A locale key, or null when no rule is active.
 */
export function resolveDailyFairPlayKey(fairPlay) {
  if (fairPlay?.upgrades && fairPlay?.ammo) {
    return 'hud.levelIntro.dailyFairPlay';
  }
  if (fairPlay?.upgrades) {
    return 'hud.levelIntro.dailyFairPlayUpgrades';
  }
  if (fairPlay?.ammo) {
    return 'hud.levelIntro.dailyFairPlayAmmo';
  }
  return null;
}

/**
 * Builds the objective banner text of a level played for the first time. The basics are never
 * named as the focus (every level has them), nor is a mechanic the level name already says.
 * @param {{levelId: number, summary: Object, maxShots: number, featuredMechanicId: string|null}} intro
 * @param {(key: string, params?: object) => string} translate - The translation function.
 * @returns {string} The one-line summary.
 */
export function buildLevelIntroText(intro, translate) {
  if (intro.arcadeMode) {
    return translate(`hud.levelIntro.arcadeModes.${intro.arcadeMode}`);
  }
  if (intro.puzzleStage) {
    const shots = intro.shots === 1
      ? translate('hud.levelIntro.puzzleShots.one')
      : translate('hud.levelIntro.puzzleShots.many', { shots: intro.shots });
    const text = translate('hud.levelIntro.puzzle', {
      stage: intro.puzzleStage,
      total: intro.totalStages,
      objective: translate(`hud.levelIntro.puzzleObjective.${intro.objective}`),
      shots,
      hint: translate(`hud.levelIntro.puzzleHints.stage${intro.puzzleStage}`)
    });
    return intro.isFirstPuzzle ? `${translate('gameplay.tutorial.puzzle')} ${text}` : text;
  }
  if (intro.mutatorKey) {
    const params = {
      mutator: translate(`gameplay.mutators.${intro.mutatorKey}`),
      effect: translate(`modals.shop.codex.mutators.${intro.mutatorKey}.description`)
    };
    const fairPlayKey = resolveDailyFairPlayKey(intro.fairPlay);
    if (!fairPlayKey) {
      return translate('hud.levelIntro.dailyMutator', params);
    }
    return translate('hud.levelIntro.dailyMutatorFair', { ...params, fairPlay: translate(fairPlayKey) });
  }
  const levelName = formatLevelName(intro.summary);
  const featuredName =
    intro.featuredMechanicId === BOARD_MECHANICS.BASICS
      ? ''
      : resolveMechanicName(intro.featuredMechanicId, translate);
  const mechanic = featuredName && !repeatsLevelName(featuredName, levelName) ? featuredName : '';
  const params = {
    id: intro.levelId,
    name: levelName,
    shots: intro.maxShots,
    mechanic
  };
  const text = translate(mechanic ? 'hud.levelIntro.summary' : 'hud.levelIntro.summaryPlain', params);
  return intro.world ? `${formatWorldIntro(intro.world, translate)} ${text}` : text;
}

/** "World 2: The Burning Forge." for the level that opens a world. */
function formatWorldIntro(world, translate) {
  return translate('worlds.intro', { number: world.number, name: translate(`worlds.names.${world.id}`) });
}

/** Accessible names that have one wording per input mode (the board's text alternative). */
export const INPUT_ARIA_HINTS = Object.freeze([{ elementId: 'game-canvas', key: 'hud.canvas.aria.label' }]);

/**
 * Splits the extras of a refresh into the one-shot ones, read from that call only, and the
 * persistent ones kept in lastExtra for the re-runs (language change, shop purchase...).
 * @param {object} extra - Extras passed to refresh.
 * @returns {{oneShot: object, persistentExtra: object}} The two halves.
 */
export function splitRefreshExtra(extra) {
  const { unlockedAchievementIds, fluxStageCleared, classicStageCleared, slingshotStageCleared, fluxPerkChosen, ...persistentExtra } = extra;
  return {
    oneShot: { unlockedAchievementIds, fluxStageCleared, classicStageCleared, slingshotStageCleared, fluxPerkChosen },
    persistentExtra
  };
}

/** Default star ceiling when no scoring config is passed to resolveNextCampaignTarget. */
export const DEFAULT_MAX_STARS = 3;

/**
 * How far a score has gone from the last star threshold it passed toward the next one.
 * @param {number} score - Current score.
 * @param {number[]} thresholds - Star thresholds, ascending.
 * @param {number|undefined} nextThreshold - The first threshold above the score, if any.
 * @returns {number} A whole percentage; 100 once every star is earned.
 */
export function computeStarProgressPct(score, thresholds, nextThreshold) {
  if (nextThreshold === undefined) {
    return FULL_PERCENT;
  }
  const passed = thresholds.filter((th) => th <= score);
  const floor = passed.length > 0 ? passed[passed.length - 1] : 0;
  const span = nextThreshold - floor;
  if (span <= 0) {
    return 0;
  }
  return Math.round(Math.max(0, Math.min(1, (score - floor) / span)) * FULL_PERCENT);
}

/**
 * Maps a pointer event type to an input mode; mouse and unknown types keep the
 * mouse/keyboard wording.
 */
export function inputModeForPointerType(pointerType) {
  return TOUCH_POINTER_TYPES.has(pointerType) ? INPUT_MODES.TOUCH : INPUT_MODES.POINTER;
}

/** Engine special-ammo block reasons mapped to their explanation. */
export const SPECIAL_AMMO_BLOCK_REASON_KEYS = Object.freeze({
  shotInFlight: 'modals.shop.specialAmmo.blocked.shotInFlight',
  stageChanging: 'modals.shop.specialAmmo.blocked.stageChanging',
  perkChoice: 'modals.shop.specialAmmo.blocked.perkChoice',
  fairPlay: 'modals.shop.specialAmmo.blocked.fairPlay'
});

/** Keys whose action is a one-shot toggle or trigger; auto-repeat must not re-fire them. */
export const REPEAT_SENSITIVE_KEY_CODES = new Set([
  'Space',
  'KeyF',
  'KeyP',
  'KeyM',
  'KeyW',
  'Enter',
  'NumpadEnter',
  'Escape'
]);
export const SPECIAL_BALL_KEY_PATTERN = /^Digit\d$/;

/**
 * Keeps only elements a keyboard user can actually reach: not disabled,
 * not tabindex="-1", not inside a hidden or inert subtree, and rendered.
 */
export function filterFocusTrapCandidates(elements) {
  return Array.from(elements).filter((el) => {
    if (!el || el.disabled || el.hidden) {
      return false;
    }
    if (typeof el.getAttribute === 'function' && el.getAttribute('tabindex') === '-1') {
      return false;
    }
    if (typeof el.closest === 'function' && el.closest(NON_INTERACTIVE_ANCESTOR_SELECTOR)) {
      return false;
    }
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
      return false;
    }
    return true;
  });
}

/** True when a held-down key repeat must be ignored (aiming arrows keep repeating). */
export function shouldIgnoreRepeatedKey(code, isRepeat) {
  if (!isRepeat || typeof code !== 'string') {
    return false;
  }
  return REPEAT_SENSITIVE_KEY_CODES.has(code) || SPECIAL_BALL_KEY_PATTERN.test(code);
}

/**
 * True for Ctrl, Cmd and Alt chords, which belong to the browser (find, tab switching,
 * history). Shift is not one of them: it selects the fast aim step.
 */
export function isBrowserShortcut(event) {
  return Boolean(event.ctrlKey || event.metaKey || event.altKey);
}

/**
 * The slide-in menu opens only in the drawer layout, over nothing else: not over a
 * dialog, and not during the victory celebration, whose dialog would open behind it.
 */
export function canOpenDrawer({ isOpen, isDrawerLayout, isModalOpen, isVictoryCelebrating }) {
  return !isOpen && isDrawerLayout && !isModalOpen && !isVictoryCelebrating;
}

/**
 * True when a shared Flux link would replace a different saved run, so the player must
 * confirm first. A link to the very run that is saved resumes it instead.
 * @param {string|null|undefined} sharedSeed - The seed read from the URL, if any.
 * @param {{engine?: {fluxSeed?: string}}|null|undefined} savedSnapshot - The stored run.
 * @returns {boolean}
 */
export function isSharedFluxOverSavedRun(sharedSeed, savedSnapshot) {
  return Boolean(sharedSeed && savedSnapshot && savedSnapshot.engine?.fluxSeed !== sharedSeed);
}

/** What the victory window's main button does: play the next level, jump to the next < 3★ level, or open the level select. */
export const VICTORY_NEXT_ACTIONS = Object.freeze({
  NEXT_LEVEL: 'nextLevel',
  NEXT_INCOMPLETE: 'nextIncomplete',
  LEVEL_SELECT: 'levelSelect'
});

/** Label of the victory window's main button, per action. */
export const VICTORY_NEXT_LABEL_KEYS = Object.freeze({
  [VICTORY_NEXT_ACTIONS.NEXT_LEVEL]: 'modals.victory.button.nextLevel',
  [VICTORY_NEXT_ACTIONS.NEXT_INCOMPLETE]: 'modals.victory.button.nextIncomplete',
  [VICTORY_NEXT_ACTIONS.LEVEL_SELECT]: 'modals.victory.button.backToLevels'
});

/**
 * Resolves the next campaign destination after winning a level. When the < 3★ filter is active,
 * looks for the next unlocked level that has not yet earned 3 stars before falling back.
 * @param {number} currentLevelId - The level just won.
 * @param {{has: (levelId: number) => boolean, firstId?: number, lastId?: number}} levelCatalog - Campaign catalog.
 * @param {{filterIncomplete?: boolean, unlockedLevel?: number, levelStats?: object, maxStars?: number}} [options]
 * @returns {{action: string, targetLevelId: number|null}}
 */
export function resolveNextCampaignTarget(
  currentLevelId,
  levelCatalog,
  { filterIncomplete = false, unlockedLevel = currentLevelId, levelStats = {}, maxStars = DEFAULT_MAX_STARS } = {}
) {
  if (filterIncomplete && Number.isInteger(levelCatalog?.firstId) && Number.isInteger(levelCatalog?.lastId)) {
    const maxReachable = Math.min(unlockedLevel, levelCatalog.lastId);
    for (let id = currentLevelId + 1; id <= maxReachable; id++) {
      if (levelCatalog.has(id) && (levelStats[id]?.stars || 0) < maxStars) {
        return { action: VICTORY_NEXT_ACTIONS.NEXT_INCOMPLETE, targetLevelId: id };
      }
    }
    const wrapLimit = Math.min(maxReachable, currentLevelId - 1);
    for (let id = levelCatalog.firstId; id <= wrapLimit; id++) {
      if (levelCatalog.has(id) && (levelStats[id]?.stars || 0) < maxStars) {
        return { action: VICTORY_NEXT_ACTIONS.NEXT_INCOMPLETE, targetLevelId: id };
      }
    }
  }
  if (levelCatalog.has(currentLevelId + 1)) {
    return { action: VICTORY_NEXT_ACTIONS.NEXT_LEVEL, targetLevelId: currentLevelId + 1 };
  }
  return { action: VICTORY_NEXT_ACTIONS.LEVEL_SELECT, targetLevelId: null };
}

/** Run metrics a near-miss line can be expressed in. */
export const RUN_METRICS = Object.freeze(['stage', 'wave', 'score']);

/**
 * Run metrics the HUD marker is shown for. Score modes already show their record in the
 * HUD, so a marker there would only repeat it.
 */
export const BEST_MARKER_METRICS = Object.freeze(['stage', 'wave']);

/**
 * Builds the informational near-miss line of the Game Over modal. Returns an empty string
 * when the engine reports no near miss. The line is never tied to a purchase.
 * @param {{ metric: string, gap: number }|null|undefined} nearMiss - Engine near-miss summary.
 * @returns {string}
 */
export function formatNearMissText(nearMiss) {
  const gap = Math.floor(Number(nearMiss?.gap));
  if (!nearMiss || !RUN_METRICS.includes(nearMiss.metric) || !Number.isFinite(gap) || gap <= 0) {
    return '';
  }
  const form = gap === 1 ? 'one' : 'other';
  return t(`modals.gameOver.nearMiss.${nearMiss.metric}.${form}`, { count: formatNumber(gap) });
}

/**
 * Builds the compact "Best: shape 12" run marker shown in the HUD during a stage or wave
 * run that has a record to beat. Empty for score modes.
 * @param {{ metric: string, best: number }|null|undefined} marker - Engine best-run marker.
 * @returns {string}
 */
export function formatBestRunMarker(marker) {
  const best = Number(marker?.best);
  if (!marker || !BEST_MARKER_METRICS.includes(marker.metric) || !Number.isFinite(best) || best <= 0) {
    return '';
  }
  return t(`hud.stats.bestRun.${marker.metric}`, { best: formatNumber(best) });
}

/**
 * Builds the calm streak-grace note. It says the grace was used only on the day it was
 * used, so it never reads as a lasting warning; otherwise it says whether a missed day is
 * still forgiven or when that comes back.
 * @param {number} streak - Current daily streak.
 * @param {{ available?: boolean, usedOn?: string|null, daysUntilAvailable?: number }|null|undefined} grace
 *   Storage grace state.
 * @param {string} todayKey - UTC date key of today.
 * @returns {string}
 */
export function formatStreakGraceText(streak, grace, todayKey) {
  if (!(streak > 0) || !grace) {
    return '';
  }
  if (grace.usedOn && grace.usedOn === todayKey) {
    return t('modals.gameOver.daily.graceUsed');
  }
  if (grace.available) {
    return t('modals.gameOver.daily.graceAvailable');
  }
  const days = Math.floor(Number(grace.daysUntilAvailable));
  return days > 0 ? t('modals.gameOver.daily.graceReturns', { days: formatNumber(days) }) : '';
}

/** i18n key of the defeat explanation; an unknown reason reads as a crossed line. */
export function gameOverReasonKey(reason) {
  const known = Object.values(GAME_OVER_REASONS).includes(reason) ? reason : GAME_OVER_REASONS.LINE_CROSSED;
  return `modals.gameOver.reason.${known}`;
}

/**
 * Where focus goes when the dialog on top changed under it (a stacked Confirm closed
 * over Pause or Levels): nowhere when focus is already inside the top dialog, else the
 * element that opened the closed dialog when it belongs to the top one, else the top
 * dialog's first reachable element.
 */
export function resolveModalFocusTarget(topModal, activeElement, preferred, focusables) {
  if (!topModal || (activeElement && topModal.contains(activeElement))) {
    return null;
  }
  if (preferred && topModal.contains(preferred) && filterFocusTrapCandidates([preferred]).length > 0) {
    return preferred;
  }
  return filterFocusTrapCandidates(focusables)[0] || null;
}

/** Latest text waiting to be written into a live region revealed this frame. */
export const pendingLiveRegionTexts = new WeakMap();

/**
 * Shows a polite live region and writes its text. A region revealed from display:none
 * is shown empty first and filled on the next frame: screen readers ignore text that
 * was already there when the region appeared.
 *
 * @param {{region: Element, textElement: Element, text: string, schedule: (cb: Function) => void}} options
 */
export function revealLiveRegion({ region, textElement, text, schedule }) {
  if (pendingLiveRegionTexts.has(textElement)) {
    region.classList.remove('hidden');
    pendingLiveRegionTexts.set(textElement, text);
    return;
  }
  if (!region.classList.contains('hidden')) {
    setTextIfChanged(textElement, text);
    return;
  }
  textElement.textContent = '';
  region.classList.remove('hidden');
  pendingLiveRegionTexts.set(textElement, text);
  schedule(() => {
    const latest = pendingLiveRegionTexts.get(textElement);
    pendingLiveRegionTexts.delete(textElement);
    if (!region.classList.contains('hidden')) {
      setTextIfChanged(textElement, latest);
    }
  });
}

/** Shows or clears the inline validation state and message on the shared Flux seed input. */
export function syncFluxSeedValidationError(elements, message = '') {
  const input = elements?.inputFluxSeed;
  const errorEl = elements?.fluxSeedError;
  const hasError = Boolean(message);
  if (errorEl) {
    setTextIfChanged(errorEl, message);
    errorEl.classList.toggle('hidden', !hasError);
  }
  if (!input) {
    return;
  }
  if (hasError) {
    setAttributeIfChanged(input, 'aria-invalid', 'true');
    if (errorEl) {
      setAttributeIfChanged(input, 'aria-describedby', errorEl.id || 'flux-seed-error');
    }
  } else {
    input.removeAttribute?.('aria-invalid');
    input.removeAttribute?.('aria-describedby');
  }
}

/** Runs a callback on the next frame, or at once where frames are not available. */
export function scheduleNextFrame(callback) {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(callback);
  } else {
    callback();
  }
}

/** Screen orientation angles, in degrees, as reported by screen.orientation.angle. */
export const SCREEN_ANGLES = Object.freeze({ PORTRAIT: 0, LANDSCAPE_LEFT: 90, UPSIDE_DOWN: 180, LANDSCAPE_RIGHT: 270 });
export const FULL_TURN_DEGREES = 360;

/**
 * Signed share of gravity pushed sideways by the device tilt. The tilt axis follows the
 * screen orientation; tilts inside the dead zone count as level, and the share reaches
 * its maximum at fullTiltDegrees.
 * @param {{gamma: number|null, beta: number|null}} orientation - A deviceorientation event.
 * @param {number} screenAngle - screen.orientation.angle.
 * @param {{fullTiltDegrees: number, deadZoneDegrees: number, maxGravityShare: number}} tiltCfg
 */
export function computeTiltShare(orientation, screenAngle, tiltCfg) {
  const angle = ((screenAngle % FULL_TURN_DEGREES) + FULL_TURN_DEGREES) % FULL_TURN_DEGREES;
  const gamma = orientation.gamma || 0;
  const beta = orientation.beta || 0;
  let degrees = gamma;
  if (angle === SCREEN_ANGLES.UPSIDE_DOWN) {
    degrees = -gamma;
  } else if (angle === SCREEN_ANGLES.LANDSCAPE_LEFT) {
    degrees = beta;
  } else if (angle === SCREEN_ANGLES.LANDSCAPE_RIGHT) {
    degrees = -beta;
  }
  const magnitude = Math.abs(degrees) - tiltCfg.deadZoneDegrees;
  if (magnitude <= 0) {
    return 0;
  }
  const span = tiltCfg.fullTiltDegrees - tiltCfg.deadZoneDegrees;
  return Math.sign(degrees) * Math.min(1, magnitude / span) * tiltCfg.maxGravityShare;
}

/** Star counts last rendered into each glyph element, so an unchanged value skips the rebuild. */
export const renderedStarGlyphs = new WeakMap();

/** Writes text only when it differs, so live regions are not re-announced needlessly. */
export function setTextIfChanged(element, text) {
  if (element && element.textContent !== text) {
    element.textContent = text;
  }
}

export function setAttributeIfChanged(element, name, value) {
  if (element && element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

/** Class of a mode button or card that the campaign has not unlocked yet. */
export const MODE_LOCKED_CLASS = 'is-locked';
/** Class of a mode button or card unlocked and not played yet. */
export const MODE_NEW_CLASS = 'is-new';
/** Class of the "New" badge shown beside a newly unlocked mode. */
export const MODE_NEW_BADGE_CLASS = 'mode-new-badge';

export const WEEKLY_ACCESS_KEY = 'weekly';

/** i18n key of each gated mode's name; the lock texts, hints and announcements reuse them. */
export const MODE_NAME_KEYS = Object.freeze({
  [GAME_MODES.ENDLESS]: 'app.nav.button.endless',
  [GAME_MODES.CLASSIC]: 'modals.levelSelect.arcade.classic',
  [GAME_MODES.PUZZLE]: 'modals.levelSelect.arcade.puzzle',
  [GAME_MODES.BLITZ]: 'modals.levelSelect.arcade.blitz',
  [GAME_MODES.FLUX]: 'app.nav.button.flux',
  [GAME_MODES.CASCADE]: 'modals.levelSelect.arcade.cascade',
  [GAME_MODES.BOSS_RUSH]: 'modals.levelSelect.arcade.bossRush',
  [GAME_MODES.HEX_GRID]: 'modals.levelSelect.arcade.hexGrid',
  [GAME_MODES.PINBALL]: 'modals.levelSelect.arcade.pinball',
  [GAME_MODES.ORBITAL]: 'modals.levelSelect.arcade.orbital',
  [GAME_MODES.CONVOY]: 'modals.levelSelect.arcade.convoy',
  [GAME_MODES.MERGE]: 'modals.levelSelect.arcade.merge',
  [GAME_MODES.SLINGSHOT]: 'modals.levelSelect.arcade.slingshot',
  [GAME_MODES.VERSUS]: 'versus.mode.name',
  [WEEKLY_ACCESS_KEY]: 'app.nav.button.weekly'
});

/**
 * Cards of the Play hub, keyed by the mode each one starts (Weekly Flux by its pseudo key):
 * element keys and the texts a card shows while unlocked. Object order is the unlock order of
 * the Arcade cards; the Duel card and Weekly Flux sit in their own sections of the hub.
 */
export const ARCADE_CARD_SPECS = Object.freeze({
  [GAME_MODES.ENDLESS]: Object.freeze({
    card: 'btnEndless',
    best: 'arcadeBestEndless',
    titleKey: 'app.nav.button.endless',
    descKey: 'modals.play.arcade.endlessDesc'
  }),
  [GAME_MODES.CLASSIC]: Object.freeze({
    card: 'btnModeClassic',
    best: 'arcadeBestClassic',
    titleKey: 'modals.levelSelect.arcade.classic',
    descKey: 'modals.levelSelect.arcade.classicDesc'
  }),
  [GAME_MODES.PUZZLE]: Object.freeze({
    card: 'btnModePuzzle',
    best: 'arcadeBestPuzzle',
    titleKey: 'modals.levelSelect.arcade.puzzle',
    descKey: 'modals.levelSelect.arcade.puzzleDesc'
  }),
  [GAME_MODES.BLITZ]: Object.freeze({
    card: 'btnModeBlitz',
    best: 'arcadeBestBlitz',
    titleKey: 'modals.levelSelect.arcade.blitz',
    descKey: 'modals.levelSelect.arcade.blitzDesc'
  }),
  [GAME_MODES.FLUX]: Object.freeze({
    card: 'btnFlux',
    best: 'arcadeBestFlux',
    titleKey: 'app.nav.button.flux',
    descKey: 'modals.play.arcade.fluxDesc'
  }),
  [GAME_MODES.CASCADE]: Object.freeze({
    card: 'btnModeCascade',
    best: 'arcadeBestCascade',
    titleKey: 'modals.levelSelect.arcade.cascade',
    descKey: 'modals.levelSelect.arcade.cascadeDesc'
  }),
  [GAME_MODES.BOSS_RUSH]: Object.freeze({
    card: 'btnModeBossRush',
    best: 'arcadeBestBossRush',
    titleKey: 'modals.levelSelect.arcade.bossRush',
    descKey: 'modals.levelSelect.arcade.bossRushDesc'
  }),
  [GAME_MODES.HEX_GRID]: Object.freeze({
    card: 'btnModeHexGrid',
    best: 'arcadeBestHexGrid',
    titleKey: 'modals.levelSelect.arcade.hexGrid',
    descKey: 'modals.levelSelect.arcade.hexGridDesc'
  }),
  [GAME_MODES.PINBALL]: Object.freeze({
    card: 'btnModePinball',
    best: 'arcadeBestPinball',
    titleKey: 'modals.levelSelect.arcade.pinball',
    descKey: 'modals.levelSelect.arcade.pinballDesc'
  }),
  [GAME_MODES.ORBITAL]: Object.freeze({
    card: 'btnModeOrbital',
    best: 'arcadeBestOrbital',
    titleKey: 'modals.levelSelect.arcade.orbital',
    descKey: 'modals.levelSelect.arcade.orbitalDesc'
  }),
  [GAME_MODES.CONVOY]: Object.freeze({
    card: 'btnModeConvoy',
    best: 'arcadeBestConvoy',
    titleKey: 'modals.levelSelect.arcade.convoy',
    descKey: 'modals.levelSelect.arcade.convoyDesc'
  }),
  [GAME_MODES.MERGE]: Object.freeze({
    card: 'btnModeMerge',
    best: 'arcadeBestMerge',
    titleKey: 'modals.levelSelect.arcade.merge',
    descKey: 'modals.levelSelect.arcade.mergeDesc'
  }),
  [GAME_MODES.SLINGSHOT]: Object.freeze({
    card: 'btnModeSlingshot',
    best: 'arcadeBestSlingshot',
    titleKey: 'modals.levelSelect.arcade.slingshot',
    descKey: 'modals.levelSelect.arcade.slingshotDesc'
  }),
  [GAME_MODES.VERSUS]: Object.freeze({
    card: 'btnModeVersus',
    best: 'arcadeBestVersus',
    titleKey: 'versus.card.title',
    descKey: 'versus.card.description'
  }),
  // Weekly Flux is not a game mode and never a new one. Its chip (the reward, or the week's
  // best) is written by the hub, so the card only hides and shows it.
  [WEEKLY_ACCESS_KEY]: Object.freeze({
    card: 'btnWeekly',
    best: 'weeklyReward',
    titleKey: 'app.nav.button.weekly',
    descKey: 'modals.play.weekly.desc',
    showNew: false,
    isChip: true
  })
});

/** Matches the leading symbols and spaces of a label such as an emoji-prefixed mode name. */
const LEADING_SYMBOLS_PATTERN = /^[^\p{L}\p{N}]+/u;

/**
 * A mode name without its leading emoji, for sentences ("Clear level 5 to unlock Puzzle").
 * @param {string} label - Translated mode name.
 * @returns {string}
 */
export function plainModeName(label) {
  const text = String(label ?? '');
  const plain = text.replace(LEADING_SYMBOLS_PATTERN, '').trim();
  return plain || text;
}

/**
 * True when the engine runs the weekly Flux of the given (current) week. A run of an older
 * week, still open after Monday 00:00 UTC, is not highlighted as the Weekly button.
 * @param {{mode?: string, isWeeklyFluxRun?: boolean, weeklyWeekKey?: string|null}} engine - Game engine.
 * @param {string} currentWeekKey - Week key of now.
 * @returns {boolean}
 */
export function isCurrentWeeklyRun(engine, currentWeekKey) {
  return engine?.mode === GAME_MODES.FLUX
    && engine.isWeeklyFluxRun === true
    && engine.weeklyWeekKey === currentWeekKey;
}

/**
 * True unless the access table says the mode is locked. A missing entry (always-open modes,
 * or storage that cannot say) never blocks a start.
 * @param {Object<string, {unlocked?: boolean}>|null|undefined} access - Storage getModeAccess().
 * @param {string} mode - Mode id.
 * @returns {boolean} False only when the access table says the mode is locked.
 */
export function isModeUnlocked(access, mode) {
  return access?.[mode]?.unlocked !== false;
}

/**
 * The texts and flags a gated mode control shows for its current access.
 * @param {string} mode - Mode id.
 * @param {Object<string, {unlocked?: boolean, isNew?: boolean, requiredLevel?: number}>|null|undefined} access
 *   Storage getModeAccess().
 * @param {(key: string, params?: object) => string} translate - Translation function.
 * @param {string} [nameKey] - Name key override (Weekly Flux shares the Flux access).
 * @returns {{isLocked: boolean, isNew: boolean, name: string, level: number, label: string,
 *   ariaLabel: string, hint: string, newBadge: string, newAria: string}}
 */
export function describeModeLock(mode, access, translate, nameKey = MODE_NAME_KEYS[mode]) {
  const entry = access?.[mode];
  const name = nameKey ? plainModeName(translate(nameKey)) : '';
  const level = Number(entry?.requiredLevel) || 0;
  const isLocked = Boolean(entry) && entry.unlocked === false;
  const isNew = Boolean(entry) && !isLocked && entry.isNew === true;
  return {
    isLocked,
    isNew,
    name,
    level,
    label: isLocked ? translate('app.nav.locked.label', { mode: name }) : '',
    ariaLabel: isLocked ? translate('app.nav.locked.aria', { mode: name, level }) : '',
    hint: isLocked ? translate('app.nav.locked.hint', { mode: name, level }) : '',
    newBadge: isNew ? translate('app.nav.locked.newBadge') : '',
    newAria: isNew ? translate('app.nav.locked.newAria', { mode: name }) : ''
  };
}

/**
 * Sets a control's label and an optional "New" badge, rebuilding only when something differs
 * (a translation pass rewrites the text of a data-i18n control, which this notices).
 * @param {HTMLElement|null} element - Button or card title.
 * @param {string} label - Label text.
 * @param {string} [badgeText] - Badge text, or empty for none.
 */
export function setModeLabel(element, label, badgeText = '') {
  if (!element) {
    return;
  }
  const expected = badgeText ? `${label} ${badgeText}` : label;
  const hasBadge = Boolean(element.querySelector?.(`.${MODE_NEW_BADGE_CLASS}`));
  if (element.textContent === expected && hasBadge === Boolean(badgeText)) {
    return;
  }
  element.textContent = label;
  if (badgeText) {
    const badge = document.createElement('span');
    badge.className = MODE_NEW_BADGE_CLASS;
    badge.textContent = badgeText;
    element.append(' ', badge);
  }
}

/** Plain names of the gated modes in a list, joined with the localized list separator. */
export function formatUnlockedModeNames(modes, translate) {
  return (Array.isArray(modes) ? modes : [])
    .filter((mode) => Object.hasOwn(MODE_NAME_KEYS, mode))
    .map((mode) => plainModeName(translate(MODE_NAME_KEYS[mode])))
    .join(translate('gameplay.feedback.achievement.listSeparator'));
}

/**
 * The victory window line for modes a campaign victory just unlocked.
 * @param {string[]} modes - Unlocked mode ids.
 * @param {(key: string, params?: object) => string} translate - Translation function.
 * @returns {string} Empty when no known gated mode is in the list.
 */
export function formatUnlockedModesText(modes, translate) {
  const known = (Array.isArray(modes) ? modes : []).filter((mode) => Object.hasOwn(MODE_NAME_KEYS, mode));
  if (known.length === 0) {
    return '';
  }
  if (known.length === 1) {
    return translate('modals.victory.unlock.single', {
      mode: plainModeName(translate(MODE_NAME_KEYS[known[0]]))
    });
  }
  return translate('modals.victory.unlock.multiple', { modes: formatUnlockedModeNames(known, translate) });
}

/** True when a control carries aria-disabled="true" (a locked mode: focusable, but inert). */
export function isAriaDisabled(element) {
  return element?.getAttribute?.('aria-disabled') === 'true';
}

/**
 * Refreshes the mobile special-balls drawer trigger with the equipped special or total stock.
 * @param {object} ui - UIManager instance.
 * @param {object} engine - Game engine.
 */
export function refreshPowerupsDrawerButton(ui, engine) {
  const toggleBtn = ui.elements?.btnPowerupsDrawer;
  if (!toggleBtn || !engine) {
    return;
  }
  const offersSpecials = Boolean(engine.offersSpecialBalls?.());
  const inventory = engine.specialInventory || {};
  let totalCount = 0;
  for (const type of SPECIAL_TYPES_ORDER) {
    if (engine.isSpecialTypeAllowed?.(type) === false) {
      continue;
    }
    const qty = inventory[type];
    if (Number.isFinite(qty) && qty > 0) {
      totalCount += qty;
    }
  }
  const equippedType = engine.currentBall?.specialType || null;
  const equippedSpec = equippedType ? ui.ballsConfig?.specialTypes?.[equippedType] : null;
  const fallbackIcon = offersSpecials ? t('hud.powerups.drawer.icon') : t('hud.launcher.polarity.icon');
  const iconText = equippedSpec?.icon || fallbackIcon;
  const countText = formatNumber(totalCount);

  setTextIfChanged(ui.elements.powerupsDrawerIcon, iconText);
  setTextIfChanged(ui.elements.powerupsDrawerCount, countText);
  ui.elements.powerupsDrawerCount?.classList.toggle('hidden', !offersSpecials || totalCount <= 0);
  toggleBtn.classList.toggle('active', Boolean(equippedType) || Boolean(engine.isPolarityFlipped));
  toggleBtn.classList.toggle('has-stock', offersSpecials && totalCount > 0);
  let ariaLabel;
  if (ui.isPowerupsDrawerOpen) {
    ariaLabel = t('hud.powerups.drawer.closeAria');
  } else if (offersSpecials) {
    ariaLabel = t('hud.powerups.drawer.openAria', { count: countText });
  } else {
    ariaLabel = t('hud.powerups.drawer.openControlsAria');
  }
  setAttributeIfChanged(toggleBtn, 'aria-label', ariaLabel);
}

/**
 * Opens or closes the mobile side drawer overlay holding controls and special spheres.
 * @param {object} ui - UIManager instance.
 * @param {boolean} isOpen - Target drawer state.
 */
export function setPowerupsDrawerOpen(ui, isOpen) {
  const canOpen =
    Boolean(isOpen)
    && ui.engine?.state === GAME_STATES.PLAYING
    && !ui.isAnyModalOpen?.()
    && !ui.isDrawerOpen
    && !ui.engine?.isVictoryCelebrating?.();
  ui.isPowerupsDrawerOpen = canOpen;
  ui.elements?.stageContainer?.classList.toggle('powerups-drawer-open', canOpen);
  const toggleBtn = ui.elements?.btnPowerupsDrawer;
  if (toggleBtn) {
    setAttributeIfChanged(toggleBtn, 'aria-expanded', String(canOpen));
    refreshPowerupsDrawerButton(ui, ui.engine);
  }
}

/** Toggles the mobile special-balls drawer overlay. */
export function togglePowerupsDrawer(ui) {
  setPowerupsDrawerOpen(ui, !ui.isPowerupsDrawerOpen);
}

function resolveStageDockReservePx(ui) {
  const dock = ui.elements?.launcherControlsDock;
  if (!dock || typeof getComputedStyle !== 'function' || typeof dock.getBoundingClientRect !== 'function') {
    return 0;
  }
  const style = getComputedStyle(dock);
  if (style.display === 'none' || style.position === 'absolute') {
    return 0;
  }
  const stageStyle = getComputedStyle(ui.elements.stageContainer);
  const gap = Number.parseFloat(stageStyle.rowGap) || 0;
  return dock.getBoundingClientRect().height + gap;
}

/** True when the current viewport is a portrait phone eligible for adaptive board height. */
export function isPortraitAdaptiveViewport(ui) {
  const maxWidth = ui.gameConfig?.canvas?.adaptivePortraitMaxWidth;
  return (
    typeof window !== 'undefined'
    && Number.isFinite(maxWidth)
    && window.innerWidth <= maxWidth
    && (typeof window.innerHeight !== 'number' || window.innerHeight >= window.innerWidth)
  );
}

function computeAdaptiveLogicalHeight(ui, stageRect) {
  const canvasCfg = ui.gameConfig.canvas;
  const baseH = ui.baseLogicalHeight ?? canvasCfg.logicalHeight;
  const maxH = canvasCfg.maxAdaptiveLogicalHeight ?? baseH;
  if (stageRect.width <= 0 || stageRect.height <= 0) {
    return canvasCfg.logicalHeight;
  }
  if (!isPortraitAdaptiveViewport(ui)) {
    return baseH;
  }
  const dockReserve = resolveStageDockReservePx(ui);
  const borderReserve =
    typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.documentElement
      ? Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-border')) || 0
      : 0;
  const availH = Math.max(1, stageRect.height - dockReserve - borderReserve);
  const fittedH = Math.round(canvasCfg.logicalWidth * (availH / stageRect.width));
  return Math.max(baseH, Math.min(maxH, fittedH));
}

/**
 * Places the touch swap cue midway between the launcher and the next sphere, wherever the mode's
 * launcher sits (the drop rail hides the cue in CSS). Where the next sphere overlaps the launcher
 * base there is no gap to mark, so the cue is hidden.
 * @param {object} ui - UIManager instance.
 */
export function syncSwapCue(ui) {
  const style = ui.elements?.canvasWrapper?.style;
  const spec = ui.engine?.getLauncherSpec?.();
  if (!style || !spec) {
    return;
  }
  const { logicalWidth, logicalHeight, launcher } = ui.gameConfig.canvas;
  const nextRingRadius = ui.engine.physicsConfig.ball.radius + launcher.nextBallRingPadding;
  const hasGap = Math.hypot(spec.nextOffsetX, spec.nextOffsetY) > launcher.baseRadius + nextRingRadius;
  style.setProperty('--swap-cue-visibility', hasGap ? 'visible' : 'hidden');
  const x = ((spec.x + spec.nextOffsetX * MATH_CONSTANTS.HALF) / logicalWidth) * FULL_PERCENT;
  const y = ((spec.y + spec.nextOffsetY * MATH_CONSTANTS.HALF) / logicalHeight) * FULL_PERCENT;
  style.setProperty('--swap-cue-x', `${x}%`);
  style.setProperty('--swap-cue-y', `${y}%`);
}

/** Sizes the board for the first time and lets the engine ask for a new fit (see BoardHeight.js). */
export function bindBoardGeometry(ui) {
  if (ui.engine) {
    ui.engine.boardGeometrySync = (options) => syncAdaptiveCanvasHeight(ui, options);
  }
  syncAdaptiveCanvasHeight(ui);
}

/**
 * Adapts the logical board height to fill tall portrait screens without stretching spheres.
 * Desktop, tablet and landscape viewports keep the authored base height.
 * @param {object} ui - UIManager instance.
 */
export function syncAdaptiveCanvasHeight(ui, { isFullRebuild = false } = {}) {
  const canvasCfg = ui.gameConfig?.canvas;
  const stage = ui.elements?.stageContainer;
  if (!canvasCfg || !stage || typeof stage.getBoundingClientRect !== 'function') {
    return;
  }
  if (ui.baseLogicalHeight === undefined) {
    ui.baseLogicalHeight = canvasCfg.logicalHeight;
  }
  // A started run keeps its height: the canvas is scaled to fit instead (see BoardHeight.js).
  // A run being restored keeps the height just put back, although its mode start unfroze it.
  const isHeightHeld = ui.engine?.isBoardFrozen || ui.engine?.isRestoringRun;
  const targetH = isHeightHeld && !isFullRebuild
    ? canvasCfg.logicalHeight
    : computeAdaptiveLogicalHeight(ui, stage.getBoundingClientRect());
  const isRendererStale = Boolean(ui.renderer) && ui.renderer.logicalHeight !== targetH;
  if (canvasCfg.logicalHeight === targetH && !isRendererStale) {
    return;
  }
  canvasCfg.logicalHeight = targetH;
  applyWorldGeometry(ui.gameConfig);
  if (ui.renderer) {
    ui.renderer.logicalWidth = canvasCfg.logicalWidth;
    ui.renderer.logicalHeight = canvasCfg.logicalHeight;
    ui.renderer.staticLayerDirty = true;
    ui.renderer.resolutionDirty = true;
  }
  ui.applyCanvasLayoutVariables?.();
  if (ui.engine && typeof ui.engine.updateAimFromAngle === 'function') {
    ui.engine.updateAimFromAngle(ui.engine.aimAngle);
  }
}
