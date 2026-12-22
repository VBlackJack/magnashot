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

import { ARENA_THEMES, MATH_CONSTANTS } from '../core/Constants.js';
import { nextWorldId, worldOfRun } from '../core/Worlds.js';

const FORCED_COLORS_QUERY = '(forced-colors: active)';

/** Asked for at the first frame that could show a picture; matches is read live from then on. */
function forcesColors(renderer) {
  renderer.forcedColorsQuery ??= globalThis.window?.matchMedia?.(FORCED_COLORS_QUERY) ?? null;
  return Boolean(renderer.forcedColorsQuery?.matches);
}

/**
 * The arena whose picture may be shown: none on lite and duel boards, in high contrast or
 * forced colours, with the setting off or without art in the config.
 */
function shownThemeId(renderer, engineState) {
  const isPlain = !renderer.gameConfig.art || renderer.lite || renderer.highContrast || !renderer.illustratedBackdrops;
  if (isPlain || engineState.versus) {
    return null;
  }
  return forcesColors(renderer) ? null : renderer.activeArenaTheme;
}

/** The pictures and looks of a run: its own picture, and the one to preload after it. */
function resolveBackdrop(themeId, engineState, art) {
  if (themeId !== ARENA_THEMES.WORLD) {
    const path = art.themes[themeId];
    return path ? { path, look: art.themeLooks[themeId], nextPath: null } : null;
  }
  const worldId = worldOfRun(engineState, art);
  if (!worldId) {
    return null;
  }
  const nextId = nextWorldId(worldId, art.worldRotation);
  return { path: art.worlds[worldId], look: art.worldLooks[worldId], nextPath: art.worlds[nextId] ?? null };
}

/**
 * Size of the picture on the board. It covers the board, then, where that would cut off its
 * sides, is first squeezed a little and then shrunk, which leaves room at the top.
 * @param {{naturalWidth: number, naturalHeight: number}} image
 * @param {number} width - Board width.
 * @param {number} height - Board height.
 * @param {{maxSqueeze: number, maxSideCrop: number}} limits - art.backdrop of the config.
 * @returns {{width: number, height: number}}
 */
export function fitBackdrop(image, width, height, { maxSqueeze, maxSideCrop }) {
  const cover = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const coverWidth = image.naturalWidth * cover;
  const widest = width / (1 - 2 * maxSideCrop);
  const squeeze = Math.max(1 - maxSqueeze, Math.min(1, widest / coverWidth));
  const shrink = Math.min(1, widest / (coverWidth * squeeze));
  return { width: coverWidth * squeeze * shrink, height: image.naturalHeight * cover * shrink };
}

/** Painted backdrop methods installed on Renderer.prototype. */
export const rendererBackdropMethods = {
  setIllustratedBackdrops(enabled) {
    this.illustratedBackdrops = Boolean(enabled);
  },

  /**
   * Follows the run being drawn: the static layer is rebuilt when the picture it should carry
   * changes. High contrast, the setting, lite and duel boards all mean no picture.
   */
  syncBackdrop(engineState) {
    const themeId = shownThemeId(this, engineState);
    const key = this.backdropKey;
    if (key.themeId === themeId && key.mode === engineState.mode && key.levelId === engineState.currentLevelId) {
      return;
    }
    Object.assign(key, { themeId, mode: engineState.mode, levelId: engineState.currentLevelId });
    const wanted = themeId ? resolveBackdrop(themeId, engineState, this.gameConfig.art) : null;
    if ((wanted?.path ?? null) === (this.backdrop?.path ?? null)) {
      // A picture that failed is asked for once more on the next level or mode.
      this.backdropRequested = this.backdropRequested && Boolean(this.readyBackdrop());
      return;
    }
    this.backdrop = wanted;
    this.backdropRequested = false;
    this.staticLayerDirty = true;
    this.onBackdropChange?.(wanted?.look.accent ?? null);
  },

  /**
   * Loads the wanted picture, then the next world's. Called once a frame has been drawn, so
   * no picture ever delays the board.
   */
  requestBackdrop() {
    const wanted = this.backdrop;
    if (!wanted || this.backdropRequested) {
      return;
    }
    this.backdropRequested = true;
    this.backdropLoader.load(wanted.path, () => {
      if (this.backdrop !== wanted) {
        return;
      }
      this.staticLayerDirty = true;
      if (wanted.nextPath) {
        this.backdropLoader.load(wanted.nextPath);
      }
    });
  },

  /** The picture to paint now, or null: the plain gradient stands in until it is decoded. */
  readyBackdrop() {
    const image = this.backdrop && this.backdropLoader.get(this.backdrop.path);
    return image ? { image, look: this.backdrop.look } : null;
  },

  /**
   * Paints the picture from the bottom edge, its side structures inside the board, and darkens
   * it. Where it does not reach the top, it fades into the gradient already painted there.
   */
  drawBackdrop(ctx, { image, look }, width, height, theme) {
    const fit = fitBackdrop(image, width, height, this.gameConfig.art.backdrop);
    const x = (width - fit.width) * MATH_CONSTANTS.HALF;
    const y = height - fit.height;
    ctx.drawImage(image, x, y, fit.width, fit.height);
    if (y > 0) {
      const fadeHeight = fit.height * this.gameConfig.art.backdrop.topFade;
      const fade = ctx.createLinearGradient(0, y, 0, y + fadeHeight);
      fade.addColorStop(0, theme.backgroundTop);
      fade.addColorStop(1, theme.transparentColor);
      ctx.fillStyle = fade;
      ctx.fillRect(0, y, width, fadeHeight);
    }
    ctx.fillStyle = look.scrimColor;
    ctx.fillRect(0, 0, width, height);
  }
};
