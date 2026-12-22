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

import { GAME_MODES, GAME_STATES } from '../core/Constants.js';
import { t } from '../core/I18n.js';
import { parseFluxSeedInput } from '../game/DailyShare.js';
import { getUtcIsoWeekKey, getWeeklyFluxSeed } from '../game/WeeklyFlux.js';
import { buildCodexPane } from './CodexView.js';
import { SHOP_TABS, rerenderWorkshopKeepingFocus, renderWorkshopContents } from './WorkshopView.js';
import {
  MODAL_FOCUSABLE_SELECTOR,
  DEFAULT_MAX_STARS,
  filterFocusTrapCandidates,
  VICTORY_NEXT_ACTIONS,
  VICTORY_NEXT_LABEL_KEYS,
  resolveNextCampaignTarget,
  resolveModalFocusTarget,
  revealLiveRegion,
  scheduleNextFrame,
  setTextIfChanged,
  setAttributeIfChanged,
  syncFluxSeedValidationError,
  isModeUnlocked,
  describeModeLock,
  WEEKLY_ACCESS_KEY
} from './UIHelpers.js';

const DEFAULT_CONFIRM_TITLE_KEY = 'modals.confirm.title.main';
const DEFAULT_CONFIRM_MESSAGE_KEY = 'modals.confirm.message';

function syncConfirmCopy(ui) {
  const copy = ui.pendingConfirmCopy;
  setTextIfChanged(ui.elements?.modalConfirmTitle, t(copy?.titleKey || DEFAULT_CONFIRM_TITLE_KEY));
  setTextIfChanged(ui.elements?.modalConfirmMessage, t(copy?.messageKey || DEFAULT_CONFIRM_MESSAGE_KEY));
}

function shouldConfirmRunLoss(ui, always) {
  const engine = ui.engine;
  const holdsStageProgress =
    (engine.mode === GAME_MODES.CLASSIC && engine.classicStage > 1) ||
    (engine.mode === GAME_MODES.FLUX && engine.fluxStage > 1) ||
    (engine.mode === GAME_MODES.PINBALL && engine.pinballStage > 1) ||
    (engine.mode === GAME_MODES.SLINGSHOT && engine.slingshotStage > 1) ||
    (engine.mode === GAME_MODES.MERGE && (engine.mergeBestTier > 1 || engine.waveCount > 1)) ||
    ((engine.mode === GAME_MODES.CONVOY ||
      engine.mode === GAME_MODES.HEX_GRID ||
      engine.mode === GAME_MODES.ORBITAL ||
      engine.mode === GAME_MODES.BOSS_RUSH ||
      engine.mode === GAME_MODES.CASCADE ||
      engine.mode === GAME_MODES.ENDLESS) &&
      engine.waveCount > 1);
  const allowsEmptyBoard = Boolean(engine.getModeBehavior?.()?.allowsEmptyBoardSnapshot?.());
  const runHasBalls = ui.isRunActive() && (engine.physicsWorld.balls.length > 0 || allowsEmptyBoard);
  return runHasBalls && (always || holdsStageProgress || engine.hasFiredInRound);
}

/**
 * Gives a button its label and keeps data-i18n in step, so a language switch keeps the
 * right wording.
 * @param {HTMLElement|null} button - The button.
 * @param {string} labelKey - Localization key of its label.
 */
function setButtonLabelKey(button, labelKey) {
  if (!button) {
    return;
  }
  setAttributeIfChanged(button, 'data-i18n', labelKey);
  setTextIfChanged(button, t(labelKey));
}

/** Methods installed on UIManager.prototype by UIManager.js. */
function openConfirmationModal(
  ui,
  actionCallback,
  confirmLabelResolver = null,
  { pauseEngine = true, titleKey = null, messageKey = null } = {}
) {
  if (!ui.elements?.modalConfirm) {
    actionCallback();
    return;
  }
  ui.pendingConfirmCallback = actionCallback;
  ui.pendingConfirmLabelResolver = confirmLabelResolver;
  ui.pendingConfirmCopy = titleKey || messageKey ? { titleKey, messageKey } : null;
  ui.updateConfirmButtonLabel();
  // Over another dialog, its opener is where focus returns when the Confirm closes.
  ui.stackedModalOpener = ui.isAnyModalOpen() ? document.activeElement : null;
  ui.saveLastFocusedElement();
  // The run holds still while the player decides, as under the menu dialogs.
  if (pauseEngine && ui.engine.state === GAME_STATES.PLAYING) {
    ui.confirmPausedRun = true;
    ui.engine.state = GAME_STATES.PAUSED;
  }
  ui.elements.modalConfirm.classList.remove('hidden');
  ui.syncModalInertState();
  if (ui.elements.btnConfirmNo) {
    ui.elements.btnConfirmNo.focus();
  }
}

export { openConfirmationModal };

export const uiModalMethods = {
  /** True when the Flux perk choice is open and is the dialog on top. */
  isFluxPerkModalTop() {
    const modal = this.elements.modalFluxPerk;
    return Boolean(modal) && !modal.classList.contains('hidden') && this.getActiveTopModal() === modal;
  },

  requestDestructiveAction(actionCallback, confirmLabelResolver = null, { always = false } = {}) {
    if (!shouldConfirmRunLoss(this, always)) {
      actionCallback();
      return;
    }
    openConfirmationModal(this, actionCallback, confirmLabelResolver);
  },

  updateConfirmButtonLabel() {
    syncConfirmCopy(this);
    if (!this.elements?.btnConfirmYes) {
      return;
    }
    const customLabel =
      typeof this.pendingConfirmLabelResolver === 'function' ? this.pendingConfirmLabelResolver() : null;
    setTextIfChanged(this.elements.btnConfirmYes, customLabel || t('modals.confirm.button.confirm'));
  },

  /**
   * Closes the Confirm without its action (No, backdrop or Escape) and resumes the run it
   * paused. Yes does not come here: its action starts another run.
   */
  dismissConfirm() {
    this.pendingConfirmCallback = null;
    this.pendingConfirmLabelResolver = null;
    this.pendingConfirmCopy = null;
    this.updateConfirmButtonLabel();
    if (this.confirmPausedRun) {
      this.confirmPausedRun = false;
      if (this.engine.state === GAME_STATES.PAUSED && !this.isDrawerOpen) {
        this.engine.state = GAME_STATES.PLAYING;
      }
    }
    this.closeOverlayModal(this.elements.modalConfirm);
  },

  /** True when the run is paused by the menu, a menu dialog or the Confirm, not by the player. */
  isRunHeldByUi() {
    return this.autoPausedByOverlay || this.confirmPausedRun;
  },

  /**
   * Focuses a control only when its dialog is the one on top: a Confirm still open over a
   * window that just appeared keeps the focus, and the window gets it when the Confirm closes.
   */
  focusInTopModal(element) {
    const topModal = this.getActiveTopModal();
    if (element && topModal && topModal.contains(element)) {
      element.focus();
    }
  },

  getVictoryTargetOptions() {
    return {
      filterIncomplete: Boolean(this.levelsFilterIncomplete),
      unlockedLevel: this.storageManager?.getUnlockedLevel?.() || this.engine.currentLevelId,
      levelStats: this.storageManager?.getLevelStats?.() || {},
      maxStars: this.gameConfig?.scoring?.maxStars || DEFAULT_MAX_STARS
    };
  },

  /** The victory window's main button names what it does: the next level, the next < 3★ level, or the level select. */
  updateNextLevelButton(engine) {
    const button = this.elements.btnNextLevel;
    if (!button) {
      return;
    }
    // The third button opens the window that fits the mode: the campaign map, or the Play hub.
    setButtonLabelKey(
      this.elements.btnLevelsVictory,
      engine.mode === GAME_MODES.CAMPAIGN ? 'modals.victory.button.levels' : 'modals.play.changeMode'
    );
    if (engine.mode === GAME_MODES.PUZZLE) {
      const totalPuzzles = this.gameConfig.puzzles?.length || 0;
      // Custom puzzles and the last official stage have no next stage.
      const hasNextStage = !engine.isCustomPuzzle && engine.currentPuzzleStage < totalPuzzles;
      const labelKey = hasNextStage
        ? VICTORY_NEXT_LABEL_KEYS[VICTORY_NEXT_ACTIONS.NEXT_LEVEL]
        : 'modals.play.changeMode';
      setButtonLabelKey(button, labelKey);
      // The third button already offers the other modes: do not show the same action twice.
      button.classList.toggle('hidden', !hasNextStage);
      return;
    }
    button.classList.remove('hidden');
    const { action } = resolveNextCampaignTarget(
      engine.currentLevelId,
      engine.levelCatalog,
      this.getVictoryTargetOptions()
    );
    setButtonLabelKey(button, VICTORY_NEXT_LABEL_KEYS[action]);
  },

  /**
   * Access of every mode (unlocked, new, required level); empty when storage cannot say. Weekly
   * Flux is added under its pseudo key: open with Flux or at its own campaign level, never new,
   * and nothing about it is stored.
   */
  getModeAccess() {
    if (typeof this.storageManager?.getModeAccess !== 'function') {
      return {};
    }
    const access = this.storageManager.getModeAccess();
    const requiredLevel = this.gameConfig?.weeklyFlux?.unlockAfterCampaignLevel ?? 0;
    const cleared = this.storageManager.getClearedCampaignLevel?.() ?? 0;
    return {
      ...access,
      [WEEKLY_ACCESS_KEY]: {
        unlocked: access[GAME_MODES.FLUX]?.unlocked === true || cleared >= requiredLevel,
        isNew: false,
        requiredLevel
      }
    };
  },

  /**
   * Runs a mode start only when the campaign unlocked that mode. A locked mode starts nothing
   * and says what to do in a polite status line.
   * @param {string} mode - Mode id.
   * @param {() => void} start - Starts the mode.
   * @returns {boolean} True when the start ran.
   */
  runIfModeUnlocked(mode, start) {
    const access = this.getModeAccess();
    if (isModeUnlocked(access, mode)) {
      start();
      return true;
    }
    this.showModeLockHint(mode, access);
    return false;
  },

  /** Tells the player which campaign level unlocks a locked mode (in the open window's status line). */
  showModeLockHint(mode, access = this.getModeAccess()) {
    const lock = describeModeLock(mode, access, t);
    if (!lock.hint) {
      return;
    }
    const hintEl = this.getStatusHintTarget();
    if (!hintEl) {
      this.announce?.(lock.hint);
      return;
    }
    revealLiveRegion({ region: hintEl, textElement: hintEl, text: lock.hint, schedule: scheduleNextFrame });
    hintEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  },

  /**
   * Starts this week's Flux run. The engine pays the one-time bonus; an engine without the
   * dedicated entry point gets the same seed through the shared-run path.
   */
  startWeeklyFluxRun() {
    if (typeof this.engine.startWeeklyFlux === 'function') {
      this.engine.startWeeklyFlux({ isRestart: false });
      return;
    }
    const weekKey = getUtcIsoWeekKey(Date.now());
    const seed = getWeeklyFluxSeed(weekKey, this.engine.fluxConfig?.seed, this.gameConfig.weeklyFlux?.seedSalt);
    this.engine.startFluxRun(seed, { isShared: true });
  },

  /** Restarts the Flux run that just ended on its own seed, keeping its shared (tilt-locked) status. */
  retrySameFluxSeed() {
    if (this.engine.fluxSeed) {
      // The restart clears the duel with the run state: read the rival first, attach it again after.
      const ghost = this.engine.ghostDuel?.ghost ?? null;
      this.hideAllModals();
      // A duel replayed on older shapes restarts on them, so the rival still meets its own board.
      const runOptions = { isShared: this.engine.isSharedFluxRun };
      if (ghost) {
        runOptions.contentVersion = this.engine.fluxContentVersion;
      }
      this.engine.startFluxRun(this.engine.fluxSeed, runOptions);
      if (ghost && this.engine.attachGhost(ghost)) {
        this.refresh(this.engine, this.lastExtra);
      }
    }
  },

  /**
   * Parses the Flux seed field of the Play hub and launches the seeded Flux run, or reveals
   * an invalid-seed message in the hub's polite hint banner.
   */
  submitFluxSeedInput() {
    const input = this.elements?.inputFluxSeed;
    if (!input) {
      return;
    }
    const seedConfig = this.engine.fluxConfig?.seed;
    const seed = parseFluxSeedInput(input.value, seedConfig);
    if (!seed) {
      const errorText = t('modals.levelSelect.fluxSeed.invalidHint', { length: seedConfig?.length });
      syncFluxSeedValidationError(this.elements, errorText);
      const hintEl = this.elements?.playHubHint;
      if (hintEl) {
        revealLiveRegion({
          region: hintEl,
          textElement: hintEl,
          text: errorText,
          schedule: scheduleNextFrame
        });
      }
      this.elements?.fluxSeedError?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      input.focus?.();
      return;
    }
    syncFluxSeedValidationError(this.elements);
    this.elements.playHubHint?.classList.add('hidden');
    this.requestDestructiveAction(
      () => {
        input.value = '';
        this.hideAllModals();
        this.engine.startFluxRun(seed, { isShared: true });
      },
      () => t('app.nav.button.flux')
    );
  },

  saveLastFocusedElement() {
    if (
      !this.isAnyModalOpen() &&
      document.activeElement &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement
    ) {
      this.lastFocusedElement = document.activeElement;
    }
  },

  /** All modals, topmost first: the first open one is the active dialog. */
  getModalsByPriority() {
    return [
      this.elements.modalConfirm,
      ...this.getOverlayModals(),
      this.elements.modalDuelResult,
      this.elements.modalDuelPause,
      this.elements.modalVictory,
      this.elements.modalGameOver,
      this.elements.modalPause,
      this.elements.modalFluxPerk
    ].filter(Boolean);
  },

  /** Dialogs opened from the menu over a run, which they pause until they close. */
  getOverlayModals() {
    return [
      this.elements.modalProgressImport,
      this.elements.modalCalibrate,
      this.elements.modalVersusLocal,
      this.elements.modalVersusTiers,
      this.elements.modalLevels,
      this.elements.modalPuzzleBuilder,
      this.elements.modalPlay,
      this.elements.modalShop,
      this.elements.modalSettings,
      this.elements.modalStats,
      this.elements.modalDuel
    ].filter(Boolean);
  },

  isAnyOverlayModalOpen() {
    return this.getOverlayModals().some((modal) => !modal.classList.contains('hidden'));
  },

  /**
   * Opens a menu dialog over the run, pausing it, and focuses the given control.
   * @param {HTMLElement} modal - The dialog to show.
   * @param {HTMLElement} [focusTarget] - The control that receives focus.
   */
  openOverlayModal(modal, focusTarget) {
    if (!modal) {
      return;
    }
    if (modal === this.elements.modalSettings) {
      this.refreshControllerFields();
      this.syncDuelNameField();
      this.progressBackup?.refresh();
    }
    if (modal === this.elements.modalSettings && this.hintsResetConfirmed) {
      this.hintsResetConfirmed = false;
      this.updateResetHintsFeedback();
    }
    this.saveLastFocusedElement();
    if (this.engine.state === GAME_STATES.PLAYING) {
      this.autoPausedByOverlay = true;
      this.engine.state = GAME_STATES.PAUSED;
    }
    modal.classList.remove('hidden');
    const modalCard = modal.querySelector?.('.modal-card');
    if (modalCard) {
      modalCard.scrollTop = 0;
    }
    if (typeof window !== 'undefined' && window.history?.pushState && window.history.state?.magnashotModal !== true) {
      try {
        window.history.pushState({ magnashotModal: true }, '');
      } catch {
        // Ignore history restrictions in sandboxed iframes/file contexts.
      }
    }
    this.syncModalInertState();
    if (focusTarget) {
      focusTarget.focus();
    }
  },

  getActiveTopModal() {
    for (const m of this.getModalsByPriority()) {
      if (!m.classList.contains('hidden')) {
        return m;
      }
    }
    return null;
  },

  trapModalFocus(e) {
    this.trapFocusWithin(this.getActiveTopModal(), e);
  },

  /** Keeps Tab and Shift+Tab cycling inside a container (a modal or the open menu). */
  trapFocusWithin(activeModal, e) {
    if (!activeModal) {
      return;
    }
    const focusables = filterFocusTrapCandidates(activeModal.querySelectorAll(MODAL_FOCUSABLE_SELECTOR));
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!activeModal.contains(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  },

  syncModalInertState() {
    this.syncMergeShakeGesture?.();
    const anyOpen = this.isAnyModalOpen();
    // The versus screen is a layer of its own over the shell: the shell stays out of reach while it is open.
    const isShellHeld = anyOpen || Boolean(this.versus);
    if (this.elements.appShell) {
      this.elements.appShell.inert = isShellHeld;
      if (isShellHeld) {
        this.elements.appShell.setAttribute('aria-hidden', 'true');
      } else {
        this.elements.appShell.removeAttribute('aria-hidden');
      }
    }
    // The duel screen itself is out of reach while one of its dialogs (pause, result) is open.
    const versusScreen = this.elements.versusScreen;
    if (versusScreen) {
      // The first-duel tutorial is a dialog over the screen too, even though it is not a registered modal.
      const isScreenHeld = Boolean(this.versus) && (anyOpen || Boolean(this.versus.tutorial));
      versusScreen.inert = isScreenHeld;
      if (isScreenHeld) {
        versusScreen.setAttribute('aria-hidden', 'true');
      } else {
        versusScreen.removeAttribute('aria-hidden');
      }
    }
    // A modal stacked on another (Confirm over Pause or Levels) leaves the
    // one underneath visible but unreachable.
    const topModal = this.getActiveTopModal();
    for (const modal of this.getModalsByPriority()) {
      const isCovered = Boolean(topModal) && modal !== topModal && !modal.classList.contains('hidden');
      modal.inert = isCovered;
      if (isCovered) {
        modal.setAttribute('aria-hidden', 'true');
      } else {
        modal.removeAttribute('aria-hidden');
      }
    }
    const wasAnyOpen = this.wasAnyModalOpen === true;
    this.wasAnyModalOpen = anyOpen;
    if (!anyOpen) {
      const saved = this.lastFocusedElement;
      this.lastFocusedElement = null;
      const isSavedReachable =
        Boolean(saved) &&
        typeof saved.focus === 'function' &&
        saved.isConnected !== false &&
        filterFocusTrapCandidates([saved]).length > 0;
      if (isSavedReachable) {
        saved.focus();
      } else if (wasAnyOpen) {
        // Nothing usable to return to (focus was on the page body, or the opener is now hidden):
        // the game canvas keeps keyboard focus inside the app instead of dropping to body.
        const canvas = this.versus ? this.elements.versusCanvas0 : this.elements.gameCanvas;
        if (canvas && typeof canvas.focus === 'function') {
          canvas.focus();
        }
      }
    }
    if (anyOpen) {
      this.keepFocusInTopModal(topModal);
    } else {
      this.stackedModalOpener = null;
    }
  },

  /** Brings focus back into the top dialog when the one that held it just closed. */
  keepFocusInTopModal(topModal) {
    if (topModal === this.elements.modalConfirm) {
      return;
    }
    const target = resolveModalFocusTarget(
      topModal,
      document.activeElement,
      this.stackedModalOpener,
      topModal.querySelectorAll(MODAL_FOCUSABLE_SELECTOR)
    );
    this.stackedModalOpener = null;
    if (target) {
      target.focus();
    }
  },

  /** The Workshop tabs in display order, each with its tab button and panel. */
  getShopTabs() {
    return [
      { name: SHOP_TABS.UPGRADES, el: this.elements.tabShopUpgrades, pane: this.elements.shopUpgradesPane },
      { name: SHOP_TABS.AMMO, el: this.elements.tabShopAmmo, pane: this.elements.shopAmmoPane },
      { name: SHOP_TABS.STYLES, el: this.elements.tabShopStyles, pane: this.elements.shopStylesPane },
      { name: SHOP_TABS.ACHIEVEMENTS, el: this.elements.tabShopAchievements, pane: this.elements.achievementsGrid },
      { name: SHOP_TABS.CODEX, el: this.elements.tabShopCodex, pane: this.elements.codexPane }
    ].filter((tab) => tab.el && tab.pane);
  },

  switchShopTab(tabName) {
    const tabs = this.getShopTabs();
    this.activeShopTab = tabs.some((tab) => tab.name === tabName) ? tabName : SHOP_TABS.UPGRADES;
    for (const { name, el, pane } of tabs) {
      const isActive = name === this.activeShopTab;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-selected', String(isActive));
      el.tabIndex = isActive ? 0 : -1;
      pane.classList.toggle('hidden', !isActive);
    }
  },

  getAffordableUpgradeCount() {
    const coins = this.storageManager.getCoins();
    let count = 0;
    for (const [upgradeKey, spec] of Object.entries(this.gameConfig.upgrades)) {
      const currentLevel = this.storageManager.getUpgradeLevel(upgradeKey);
      if (currentLevel < spec.maxLevel && coins >= this.storageManager.getUpgradeCost(upgradeKey)) {
        count++;
      }
    }
    return count;
  },

  closeOverlayModal(modalElement) {
    modalElement.classList.add('hidden');
    const isMapOrHub = modalElement === this.elements.modalLevels || modalElement === this.elements.modalPlay;
    if (modalElement === this.elements.modalLevels) {
      this.elements.levelsChapterHint?.classList.add('hidden');
      // The map opened from the hub hands focus back to the button that opened it.
      const hub = this.elements.modalPlay;
      if (hub && !hub.classList.contains('hidden')) {
        this.stackedModalOpener = this.elements.btnCampaignMap;
      }
    }
    if (modalElement === this.elements.modalPuzzleBuilder) {
      const hub = this.elements.modalPlay;
      if (hub && !hub.classList.contains('hidden') && this.elements.btnPuzzleBuilder) {
        this.stackedModalOpener = this.elements.btnPuzzleBuilder;
      }
    }
    if (modalElement === this.elements.modalPlay) {
      this.elements.playHubHint?.classList.add('hidden');
      syncFluxSeedValidationError(this.elements);
    }
    if (modalElement === this.elements.modalSettings) {
      this.audioManager?.stopMusicPreview?.();
    }
    if (modalElement === this.elements.modalStats) {
      // Opened over the Daily game over: focus returns to its History button.
      if (this.statsOpener?.isConnected) {
        this.stackedModalOpener = this.statsOpener;
      }
      this.statsOpener = null;
    }
    const otherOverlayStillOpen =
      this.isAnyOverlayModalOpen() ||
      Boolean(this.elements.modalConfirm && !this.elements.modalConfirm.classList.contains('hidden'));

    if (!otherOverlayStillOpen && !this.isDrawerOpen && !this.versus) {
      if (this.autoPausedByOverlay && this.engine.state === GAME_STATES.PAUSED) {
        this.autoPausedByOverlay = false;
        this.engine.state = GAME_STATES.PLAYING;
        this.elements.modalPause.classList.add('hidden');
      } else if (this.engine.state === GAME_STATES.VICTORY && !this.engine.isVictoryCelebrating()) {
        this.isVictoryModalRevealed = true;
        this.updateNextLevelButton(this.engine);
        // A chest may have been opened from the menu that just closed.
        this.syncVictoryChestLine?.(this.engine, this.engine.victorySummary, false);
        this.elements.modalVictory.classList.remove('hidden');
        if (isMapOrHub) {
          this.stackedModalOpener = this.elements.btnLevelsVictory;
        }
      } else if (this.engine.state === GAME_STATES.GAME_OVER) {
        this.elements.modalGameOver.classList.remove('hidden');
        if (isMapOrHub) {
          this.stackedModalOpener = this.elements.btnLevelsGameOver;
        }
      } else if (this.engine.state === GAME_STATES.PAUSED && !this.isRunHeldByUi()) {
        if (isMapOrHub) {
          this.stackedModalOpener = this.elements.btnLevelsPause;
        } else if (modalElement === this.elements.modalSettings) {
          this.stackedModalOpener = this.elements.btnSettingsPause;
        }
        this.elements.modalPause.classList.remove('hidden');
      }
    }
    this.syncModalInertState();
  },

  isAnyModalOpen() {
    return this.getModalsByPriority().some((modal) => !modal.classList.contains('hidden'));
  },

  hideAllModals() {
    this.autoPausedByOverlay = false;
    // A closed hub two-player flow must not redirect the next picker return.
    this.versusTierOpener = null;
    this.confirmPausedRun = false;
    this.pendingConfirmCallback = null;
    this.pendingConfirmLabelResolver = null;
    this.pendingConfirmCopy = null;
    this.updateConfirmButtonLabel?.();
    this.stopDailyCountdown();
    this.elements.levelsChapterHint?.classList.add('hidden');
    this.elements.playHubHint?.classList.add('hidden');
    syncFluxSeedValidationError(this.elements);
    for (const modal of this.getModalsByPriority()) {
      modal.classList.add('hidden');
    }
    this.syncModalInertState();
  },

  /**
   * @param {string} [tabName] - Tab to show; the last one used when omitted.
   */
  openShopModal(tabName = this.activeShopTab) {
    this.renderShopContents();
    if (this.elements.codexPane) {
      this.buildCodexPane();
    }
    this.switchShopTab(tabName);
    this.openOverlayModal(this.elements.modalShop, this.elements.btnCloseShop);
  },

  /**
   * Re-renders the shop after a purchase without reopening it, then puts
   * focus back on the same buy button (or the nearest usable one when that
   * button just became disabled).
   */
  rerenderShopKeepingFocus(focusSelector, fallbackSlotIndex = 0) {
    rerenderWorkshopKeepingFocus.call(this, focusSelector, fallbackSlotIndex);
  },

  renderShopContents() {
    renderWorkshopContents.call(this);
  },

  buildCodexPane() {
    buildCodexPane.call(this);
  },
};
