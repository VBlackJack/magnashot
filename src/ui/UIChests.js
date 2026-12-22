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

import { CHEST_STATUS } from '../core/ChapterChests.js';
import { GAME_MODES } from '../core/Constants.js';
import { t, formatNumber } from '../core/I18n.js';
import { revealLiveRegion, scheduleNextFrame, setTextIfChanged } from './UIHelpers.js';

const HIDDEN_CLASS = 'hidden';
const FULL_PERCENT = 100;
/** One waiting chest is opened from its own button; the bulk button is for several. */
const MIN_CHESTS_FOR_BULK_CLAIM = 2;
const CHEST_KEY_PREFIX = 'modals.levelSelect.chests.';
const SOUND_CHEST = 'achievement';

const chestKey = (suffix) => `${CHEST_KEY_PREFIX}${suffix}`;

function createChestButton(index) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chest';
  button.dataset.chest = String(index);
  const glyph = document.createElement('span');
  glyph.className = 'chest-glyph';
  glyph.setAttribute('aria-hidden', 'true');
  const threshold = document.createElement('span');
  threshold.className = 'chest-threshold';
  threshold.setAttribute('aria-hidden', 'true');
  button.append(glyph, threshold);
  return button;
}

/** Writes the state of one chest; shape and glyph tell the states apart, not colour alone. */
function fillChestButton(button, chest, maxStars) {
  // Only the state classes change: others, such as the gamepad focus ring, stay.
  for (const status of Object.values(CHEST_STATUS)) {
    button.classList.toggle(`chest--${status}`, status === chest.status);
  }
  button.style.left = `${(chest.threshold / maxStars) * FULL_PERCENT}%`;
  const [glyph, threshold] = button.children;
  setTextIfChanged(glyph, t(chestKey(`glyph.${chest.status}`)));
  setTextIfChanged(threshold, formatNumber(chest.threshold));
  button.setAttribute('aria-label', t(chestKey(`aria.${chest.status}`), {
    index: formatNumber(chest.index + 1),
    stars: formatNumber(chest.threshold),
    coins: formatNumber(chest.reward)
  }));
  button.setAttribute('aria-disabled', String(chest.status !== CHEST_STATUS.READY));
}

/** Chapter chest views installed on UIManager.prototype. */
export const uiChestMethods = {
  /**
   * Places the chests of a chapter on its star track, and the bulk claim button.
   * @param {object} chapter - Catalog chapter shown by the campaign map.
   */
  renderChapterChests(chapter) {
    const host = this.elements.levelsChests;
    const view = host ? this.storageManager.describeChapterChests?.(chapter) : null;
    if (!view) {
      return;
    }
    if (host.children.length !== view.chests.length) {
      host.replaceChildren(...view.chests.map((chest) => createChestButton(chest.index)));
    }
    const maxStars = view.maxStars;
    view.chests.forEach((chest, index) => fillChestButton(host.children[index], chest, maxStars));
    this.syncChestClaimAll();
  },

  /** Shows the bulk claim button when several chests wait, across all chapters. */
  syncChestClaimAll() {
    const button = this.elements.btnClaimAllChests;
    if (!button) {
      return;
    }
    const count = this.countReadyChests();
    const isShown = count >= MIN_CHESTS_FOR_BULK_CLAIM;
    button.classList.toggle(HIDDEN_CLASS, !isShown);
    if (isShown) {
      setTextIfChanged(button, t(chestKey('claimAll'), { count: formatNumber(count) }));
    }
  },

  countReadyChests() {
    return this.storageManager.listReadyChests?.(this.engine.levelCatalog.listChapters()).length ?? 0;
  },

  /** Number of waiting chests on the button that opens the campaign map. */
  syncChestBadge() {
    const badge = this.elements.campaignMapBadge;
    if (!badge) {
      return;
    }
    const count = this.countReadyChests();
    badge.classList.toggle(HIDDEN_CLASS, count === 0);
    setTextIfChanged(badge, count > 0 ? formatNumber(count) : '');
    setTextIfChanged(
      this.elements.campaignMapBadgeText,
      count > 0 ? t(chestKey(count === 1 ? 'badge.one' : 'badge.other'), { count: formatNumber(count) }) : ''
    );
  },

  /**
   * A tap on a chest of the track: opens a ready one, and says what a locked one needs.
   * @param {Event} event - Click on the chest group.
   */
  handleChestClick(event) {
    const button = event.target.closest?.('[data-chest]');
    const chapter = this.engine.levelCatalog.listChapters()[this.levelsChapterIndex];
    const view = button && chapter ? this.storageManager.describeChapterChests?.(chapter) : null;
    const chest = view?.chests[Number(button.dataset.chest)];
    if (!chest) {
      return;
    }
    if (chest.status === CHEST_STATUS.READY) {
      this.claimChests([chapter], chest.index);
    } else if (chest.status === CHEST_STATUS.LOCKED) {
      const missing = chest.threshold - view.stars;
      const form = missing === 1 ? 'lockedHint.one' : 'lockedHint.other';
      this.showChestMessage(t(chestKey(form), { count: formatNumber(missing) }));
    } else {
      // Already opened elsewhere, such as in another tab: the track catches up.
      this.syncChests();
    }
  },

  /** Redraws the shown track, the bulk button and the badge from what is stored. */
  syncChests() {
    this.renderChapterChests(this.engine.levelCatalog.listChapters()[this.levelsChapterIndex]);
    this.syncChestBadge();
  },

  /** Opens every waiting chest of the campaign at once. */
  claimAllChests() {
    this.claimChests(this.engine.levelCatalog.listChapters(), null);
    // The bulk button is gone: keep the focus inside the map.
    this.elements.levelsChapterSelect?.focus();
  },

  claimChests(chapters, index) {
    const result = this.storageManager.claimChapterChests?.(chapters, index);
    if (!result) {
      return;
    }
    if (result.count === 0) {
      this.syncChests();
      if (result.isStorageFull) {
        // The refresh also raises the storage warning of the HUD.
        this.refresh(this.engine, this.lastExtra);
        this.showChestMessage(t('modals.settings.progress.status.quotaExceeded'));
      }
      return;
    }
    this.audioManager.playEffect(SOUND_CHEST);
    this.syncChests();
    this.refresh(this.engine, this.lastExtra);
    this.showChestMessage(t(chestKey(result.count === 1 ? 'opened.one' : 'opened.other'), {
      count: formatNumber(result.count),
      coins: formatNumber(result.coins)
    }));
  },

  /** Writes to the status line of the map, which screen readers announce. */
  showChestMessage(text) {
    const region = this.elements.levelsChapterHint;
    if (!region) {
      this.announce(text);
      return;
    }
    revealLiveRegion({ region, textElement: region, text, schedule: scheduleNextFrame });
  },

  /**
   * One line on the victory dialog when this victory made a chest ready.
   * @param {object} engine - Game engine.
   * @param {{newlyEarnedStars?: number}} summary - Victory summary.
   * @param {boolean} isJustRevealed - True on the first showing, when it is announced.
   */
  syncVictoryChestLine(engine, summary, isJustRevealed) {
    const line = this.elements.btnVictoryChest;
    if (!line) {
      return;
    }
    const gained = engine.mode === GAME_MODES.CAMPAIGN ? summary?.newlyEarnedStars || 0 : 0;
    const chapter = gained > 0
      ? engine.levelCatalog.listChapters()[engine.levelCatalog.chapterIndexOf(engine.currentLevelId)]
      : null;
    const view = chapter ? this.storageManager.describeChapterChests?.(chapter) : null;
    const isNewlyReady = Boolean(view?.chests.some(
      (chest) => chest.status === CHEST_STATUS.READY && chest.threshold > view.stars - gained
    ));
    line.classList.toggle(HIDDEN_CLASS, !isNewlyReady);
    if (isNewlyReady && isJustRevealed) {
      this.announce(t(chestKey('victory')));
    }
  },

  /** Listeners of the chest controls. */
  bindChestEvents() {
    const els = this.elements;
    els.levelsChests?.addEventListener('click', (event) => this.handleChestClick(event));
    els.btnClaimAllChests?.addEventListener('click', () => this.claimAllChests());
    els.btnVictoryChest?.addEventListener('click', () => {
      this.openChestMap();
    });
  },

  /** Opens the map on the chapter of the level just won, with the focus on its ready chest. */
  openChestMap() {
    this.hideAllModals();
    this.openLevelsModal();
    const catalog = this.engine.levelCatalog;
    const chapterIndex = catalog.chapterIndexOf(this.engine.currentLevelId);
    if (chapterIndex !== this.levelsChapterIndex) {
      this.selectLevelChapter(chapterIndex);
    }
    this.elements.levelsChests?.querySelector('.chest--ready')?.focus();
  }
};
