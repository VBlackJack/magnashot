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

import { t, formatNumber } from '../core/I18n.js';
import { setTextIfChanged } from './UIHelpers.js';

/** Skip offer of the game over dialog, installed on UIManager.prototype. */
export const uiLevelSkipMethods = {
  /** @param {object} engine - Game engine whose run just ended. */
  syncSkipOffer(engine) {
    this.elements.btnSkipLevel?.classList.toggle('hidden', !engine.canSkipLevel?.());
  },

  /** Skips the lost level and starts the next one. */
  skipStuckLevel() {
    const engine = this.engine;
    if (!engine.canSkipLevel?.()) {
      return;
    }
    const level = engine.currentLevelId;
    this.hideAllModals();
    if (!engine.skipLevel()) {
      // Storage refused the skip mark: the result comes back and says why.
      this.refresh(engine, this.lastExtra);
      const message = t('modals.settings.progress.status.quotaExceeded');
      setTextIfChanged(this.elements.gameOverReason, message);
      this.announce(message);
      // Never left on the paid Continue button, which a second Enter would buy.
      const skip = this.elements.btnSkipLevel;
      this.focusInTopModal(skip?.classList.contains('hidden') ? this.elements.btnRetry : skip);
      return;
    }
    this.announce(t('modals.gameOver.skipped', { level: formatNumber(level), next: formatNumber(level + 1) }));
  },

  bindLevelSkipEvents() {
    this.elements.btnSkipLevel?.addEventListener('click', () => this.skipStuckLevel());
  }
};
