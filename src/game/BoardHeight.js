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

/**
 * The board height follows the viewport only until the first shot of a run. From then on the
 * height, the danger line and the launcher stay put (the canvas is scaled to fit instead),
 * because the spheres do not move with them: a browser toolbar, a rotation or a gamepad
 * plugged in would otherwise end the game. `engine.boardGeometrySync` is set by the UI.
 */

import { applyWorldGeometry } from '../core/WorldGeometry.js';

/** Stops the board height from following the viewport. */
export function freezeBoardHeight(engine) {
  engine.isBoardFrozen = true;
}

/** A new run is about to build its board: it takes the current viewport again. */
export function releaseBoardHeight(engine) {
  engine.isBoardFrozen = false;
  if (!engine.isRestoringRun) {
    engine.boardGeometrySync?.();
  }
}

/**
 * A stage inside a run is about to replace the whole board, leaving no sphere behind: the new
 * one takes the current viewport. The height stays frozen afterwards.
 */
export function refitRebuiltBoard(engine) {
  if (!engine.isRestoringRun) {
    engine.boardGeometrySync?.({ isFullRebuild: true });
  }
}

/**
 * The height a saved run was played on, when it holds one inside the configured bounds.
 * @returns {number|null}
 */
export function readSavedBoardHeight(engine, snapshot) {
  const height = snapshot?.boardHeight;
  const isInBounds =
    Number.isFinite(height) &&
    height >= engine.baseBoardHeight &&
    height <= engine.gameConfig.canvas.maxAdaptiveLogicalHeight;
  return isInBounds ? height : null;
}

/** Puts the saved height back before the board is rebuilt, so obstacles land where they were. */
export function applyBoardHeight(engine, height) {
  if (height !== null) {
    engine.gameConfig.canvas.logicalHeight = height;
    applyWorldGeometry(engine.gameConfig);
  }
}

/**
 * Freezes a restored run that had already started: on its saved height, or, for a run saved
 * before the height was stored, on the current viewport.
 */
export function freezeRestoredBoard(engine, savedHeight) {
  if (savedHeight === null) {
    engine.boardGeometrySync?.();
    if (!engine.hasFiredInRound && !(engine.score > 0)) {
      return;
    }
  }
  freezeBoardHeight(engine);
  engine.boardGeometrySync?.();
  engine.updateAimFromAngle(engine.aimAngle);
}
