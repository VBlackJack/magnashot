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

import { describeRank } from '../core/PlayerRank.js';
import { GAME_STATES } from '../core/Constants.js';
import { t, formatNumber } from '../core/I18n.js';
import { splitPlayTime } from '../core/PlayerStats.js';
import { scheduleNextFrame, setTextIfChanged, STANDALONE_DISPLAY_QUERY } from './UIHelpers.js';

const PERCENT = 100;
const HIDDEN_CLASS = 'hidden';
const stripParts = new WeakMap();

function createNode(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/** The rank strip of one host element, built on first use: badge, title, gain, bar and note. */
function ensureStrip(host) {
  let parts = stripParts.get(host);
  if (parts) {
    return parts;
  }
  const badge = createNode('span', 'rank-badge');
  badge.setAttribute('aria-hidden', 'true');
  const body = createNode('div', 'rank-body');
  const head = createNode('p', 'rank-head');
  const rankText = createNode('span', 'visually-hidden');
  const title = createNode('span', 'rank-title');
  const gain = createNode('span', 'rank-gain');
  head.append(rankText, ' ', title, ' ', gain);
  const bar = createNode('div', 'rank-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = createNode('div', 'rank-bar-fill');
  bar.append(fill);
  const note = createNode('p', 'rank-note hidden');
  body.append(head, bar, note);
  host.replaceChildren(badge, body);
  parts = { badge, rankText, title, gain, fill, note };
  stripParts.set(host, parts);
  return parts;
}

const titleName = (view) => t(`rank.titles.${view.titleIndex}`);
const toWidth = (progress) => `${Math.round(progress * PERCENT)}%`;

/**
 * Lays the illustrated medallion over the drawn one once its image has loaded. A missing or
 * blocked image leaves the drawn medallion; styles keep it too in high contrast.
 * @param {HTMLElement} badge - Rank badge.
 * @param {string|undefined} path - Picture of the title the badge shows.
 */
function showMedalArt(badge, path) {
  if (typeof Image !== 'function' || !badge.dataset || !path || badge.dataset.artPath === path) {
    return;
  }
  badge.dataset.artPath = path;
  delete badge.dataset.hasArt;
  const image = new Image();
  image.addEventListener('load', () => {
    if (badge.dataset.artPath !== path) {
      return;
    }
    badge.style.setProperty('--medal-art', `url("${new URL(path, document.baseURI).href}")`);
    badge.dataset.hasArt = 'true';
  });
  // Forgotten, so the next fill tries again.
  image.addEventListener('error', () => delete badge.dataset.artPath);
  image.src = path;
}

/** Writes rank number, title and bar; the bar is left to the caller when it is animated. */
function fillIdentity(host, view, art) {
  const parts = ensureStrip(host);
  parts.badge.className = `rank-badge rank-badge--${view.titleIndex}`;
  showMedalArt(parts.badge, art?.ranks?.[view.titleIndex]);
  setTextIfChanged(parts.badge, formatNumber(view.rank));
  setTextIfChanged(parts.rankText, t('rank.badge', { rank: formatNumber(view.rank) }));
  setTextIfChanged(parts.title, titleName(view));
  return parts;
}

/** The celebration line of a strip, empty when no rank was reached and nothing was paid. */
function formatRankNote(rank, rankedUp) {
  const params = { rank: formatNumber(rank.rank), coins: formatNumber(rank.coins) };
  if (rankedUp) {
    return t(rank.coins > 0 ? 'rank.up' : 'rank.upNoCoins', params);
  }
  return rank.coins > 0 ? t('rank.reward', params) : '';
}

function createProfileTile(label, value) {
  const tile = createNode('div', 'stats-tile');
  const term = createNode('dt', 'stats-tile-label');
  term.textContent = label;
  const detail = createNode('dd', 'stats-tile-value');
  detail.textContent = value;
  tile.append(term, detail);
  return tile;
}

/** Player rank views installed on UIManager.prototype. */
export const uiRankMethods = {
  /**
   * Pays the rank rewards of a finished run and returns what its result screen shows.
   * @param {number|null} fromXp - XP when the run started (null: nothing to compare with).
   * @returns {{rank: object, fromXp: number, shown: boolean}|null}
   */
  buildRankReport(fromXp) {
    const rank = this.storageManager.claimPlayerRank?.();
    if (!rank) {
      return null;
    }
    this.requestPersistentStorage();
    return { rank, fromXp: fromXp ?? rank.xp, shown: false };
  },

  /**
   * Claims the rank once per round end, before the HUD reads the coins and the Continue price.
   * @param {object} engine - Game engine.
   */
  syncRunRank(engine) {
    const isOver = engine.state === GAME_STATES.GAME_OVER
      || (engine.state === GAME_STATES.VICTORY && !engine.isVictoryCelebrating?.());
    if (!isOver) {
      this.rankReport = null;
      return;
    }
    if (!this.rankReport) {
      engine.flushPlayerStats?.();
      this.rankReport = this.buildRankReport(engine.runStartXp);
    }
  },

  /**
   * Progress lives only in local storage, which a browser may evict: ask once to keep it.
   * Only when the game runs installed: in a browser tab some browsers (Firefox) open a
   * permission prompt over the result screen, so nothing is asked there.
   */
  requestPersistentStorage() {
    const storage = globalThis.navigator?.storage;
    const isInstalled = globalThis.matchMedia?.(STANDALONE_DISPLAY_QUERY).matches === true
      || globalThis.navigator?.standalone === true;
    if (!isInstalled || !storage?.persist || !this.storageManager.claimStoragePersistRequest?.()) {
      return;
    }
    // A refusal or a failure changes nothing for the player, so errors are ignored on purpose.
    storage.persist().catch(() => {});
  },

  /**
   * Fills the rank strip of a result screen. The first call for a report animates the bar,
   * plays the rank sound and announces it; later calls only rewrite the texts.
   * @param {HTMLElement|null} host - Strip element of the dialog.
   * @param {{rank: object, fromXp: number, shown: boolean}|null} report - From buildRankReport.
   */
  showRunRank(host, report) {
    if (!host) {
      return;
    }
    host.classList.toggle(HIDDEN_CLASS, !report);
    if (!report) {
      return;
    }
    const { rank, fromXp } = report;
    const from = describeRank(fromXp, this.gameConfig.playerRank);
    // A rank already paid was announced then (same run after Continue, or a duel meanwhile).
    const rankedUp = rank.rank > from.rank && rank.ranks > 0;
    const parts = fillIdentity(host, rank, this.gameConfig.art);
    const gain = t('rank.gain', { xp: formatNumber(Math.max(0, rank.xp - fromXp)) });
    setTextIfChanged(parts.gain, gain);
    const note = formatRankNote(rank, rankedUp);
    setTextIfChanged(parts.note, note);
    parts.note.classList.toggle(HIDDEN_CLASS, !note);
    host.classList.toggle('is-rank-up', Boolean(note));
    if (report.shown) {
      parts.fill.style.width = toWidth(rank.progress);
      return;
    }
    report.shown = true;
    this.animateRankBar(parts.fill, rankedUp ? 0 : from.progress, rank.progress);
    if (rank.coins > 0) {
      this.audioManager.playEffect('achievement');
    }
    const summary = t('rank.announce', { gain, rank: formatNumber(rank.rank), title: titleName(rank) });
    this.announce(note ? `${summary} ${note}` : summary);
  },

  /** Fills the bar from where the run started; under reduced motion it shows the end at once. */
  animateRankBar(fill, from, to) {
    if (this.storageManager.getReducedMotion()) {
      fill.style.width = toWidth(to);
      return;
    }
    fill.style.width = toWidth(from);
    // Two frames: the start width must be painted before the transition can run from it.
    scheduleNextFrame(() => scheduleNextFrame(() => {
      fill.style.width = toWidth(to);
    }));
  },

  /** Rank of the slide-in menu's stats card. */
  renderDrawerRank() {
    const host = this.elements.drawerRank;
    const view = host ? this.engine.getLivePlayerRank?.() : null;
    if (!view) {
      return;
    }
    fillIdentity(host, view, this.gameConfig?.art).fill.style.width = toWidth(view.progress);
  },

  /**
   * Profile header of the stats window: medallion, title, bar and the lifetime figures.
   * @param {Array<{label: string, value: string}>} general - Play time and shots, when known.
   */
  renderStatsProfile(general) {
    const { statsProfile: section, statsProfileRank: host, statsProfileNext: next, statsProfileTiles: tiles } =
      this.elements;
    const view = host ? this.engine.getLivePlayerRank?.() : null;
    section?.classList.toggle(HIDDEN_CLASS, !view);
    if (!view) {
      return;
    }
    fillIdentity(host, view, this.gameConfig?.art).fill.style.width = toWidth(view.progress);
    setTextIfChanged(
      next,
      view.isMax
        ? t('rank.max')
        : t('rank.toNext', { xp: formatNumber(view.toNext), rank: formatNumber(view.rank + 1) })
    );
    const { hours, minutes } = splitPlayTime(view.playMs);
    const figures = general.length > 0 ? general : [
      {
        label: t('modals.stats.overview.playTime'),
        value: t('modals.stats.overview.playTimeValue', { hours: formatNumber(hours), minutes: formatNumber(minutes) })
      },
      { label: t('modals.stats.overview.shots'), value: formatNumber(view.shots) }
    ];
    tiles.replaceChildren(
      createProfileTile(t('rank.profile.stars'), formatNumber(view.stars)),
      createProfileTile(
        t('rank.profile.achievements'),
        t('rank.profile.achievementsValue', {
          done: formatNumber(view.achievements),
          total: formatNumber(view.achievementTotal)
        })
      ),
      ...figures.map(({ label, value }) => createProfileTile(label, value))
    );
  }
};
