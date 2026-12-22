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

import { DAILY_REMINDER } from '../core/DailyReminder.js';
import { SeededRandom } from '../core/SeededRandom.js';
import { t } from '../core/I18n.js';
import { MODE_NEW_CLASS, setTextIfChanged } from './UIHelpers.js';

const HIDDEN_CLASS = 'hidden';
const HOST_CLASS = 'daily-dot-host';
const DOT_CLASS = 'daily-dot';
const STREAK_CLASS = 'is-streak';

/**
 * The buttons that carry the dot: the menu's Play, the desktop quick Play and the menu button
 * of the top bar. `labelKey` names the button; `newLabelKey` when it also announces a new mode.
 */
const REMINDER_BUTTONS = Object.freeze([
  { find: (els) => els.btnPlay, labelKey: 'app.drawer.button.play', newLabelKey: 'app.drawer.button.playNewAria' },
  { find: (els) => els.btnQuickPlay, labelKey: 'app.drawer.button.play', newLabelKey: 'app.drawer.button.playNewAria' },
  { find: (els) => els.btnMenu, labelKey: 'app.drawer.button.openAria', isLabelled: true }
]);

function ensureDot(button) {
  let dot = button.querySelector(`.${DOT_CLASS}`);
  if (!dot) {
    dot = document.createElement('span');
    dot.className = DOT_CLASS;
    dot.setAttribute('aria-hidden', 'true');
    button.classList.add(HOST_CLASS);
    button.append(dot);
  }
  return dot;
}

function syncDot(button, state) {
  const dot = ensureDot(button);
  const isStreak = state === DAILY_REMINDER.STREAK;
  dot.classList.toggle(HIDDEN_CLASS, state === DAILY_REMINDER.NONE);
  dot.classList.toggle(STREAK_CLASS, isStreak);
  // The stronger dot also differs by its mark, not by colour and size alone.
  setTextIfChanged(dot, isStreak ? t('app.drawer.button.streakMark') : '');
}

/** A streak at risk is part of the accessible name; otherwise the name is the button's own. */
function syncName(button, state, { labelKey, newLabelKey, isLabelled }) {
  const isNew = Boolean(newLabelKey) && button.classList.contains(MODE_NEW_CLASS);
  const name = t(isNew ? newLabelKey : labelKey);
  if (state === DAILY_REMINDER.STREAK) {
    button.setAttribute('aria-label', t('app.drawer.button.streakAria', { name }));
  } else if (isNew || isLabelled) {
    button.setAttribute('aria-label', name);
  } else {
    button.removeAttribute('aria-label');
  }
}

/** Daily reminder dot, installed on UIManager.prototype. */
export const uiDailyReminderMethods = {
  syncDailyReminder() {
    const state = this.storageManager?.getDailyReminder?.(SeededRandom.getTodayDateKey());
    if (!state) {
      return;
    }
    for (const spec of REMINDER_BUTTONS) {
      const button = spec.find(this.elements);
      if (typeof button?.querySelector === 'function') {
        syncDot(button, state);
        syncName(button, state, spec);
      }
    }
  }
};
