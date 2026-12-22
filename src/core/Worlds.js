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

import { GAME_MODES } from './Constants.js';

/**
 * Which painted world a run plays in. The campaign goes through the worlds chapter by chapter
 * in the configured order; every other mode has one fixed world.
 */

/** Zero-based place of the world of a chapter in the rotation. */
function rotationIndex(chapterIndex, rotation) {
  return Math.floor(chapterIndex / rotation.chaptersPerWorld) % rotation.order.length;
}

/**
 * @param {object} catalog - Level catalog.
 * @param {number} levelId - Campaign level.
 * @param {{chaptersPerWorld: number, order: string[]}|undefined} rotation - art.worldRotation of
 *   the config. Right after an update a slow network can serve the previous config, without it.
 * @returns {{id: string, number: number}|null} World of the level (number is its 1-based place);
 *   null without a rotation.
 */
export function campaignWorld(catalog, levelId, rotation) {
  if (!rotation) {
    return null;
  }
  const index = rotationIndex(catalog.chapterIndexOf(levelId), rotation);
  return { id: rotation.order[index], number: index + 1 };
}

/**
 * @returns {{id: string, number: number}|null} The world a level opens: set on the first level
 *   of the first chapter of every world after the first one.
 */
export function openedWorld(catalog, levelId, rotation) {
  const chapterIndex = catalog.chapterIndexOf(levelId);
  const chapter = catalog.listChapters()[chapterIndex];
  const isOpening = Boolean(rotation) && chapterIndex > 0 && chapterIndex % rotation.chaptersPerWorld === 0 && chapter.firstId === levelId;
  return isOpening ? campaignWorld(catalog, levelId, rotation) : null;
}

/** The world that follows another in the campaign. */
export function nextWorldId(worldId, rotation) {
  const index = rotation.order.indexOf(worldId);
  return index < 0 ? null : rotation.order[(index + 1) % rotation.order.length];
}

/**
 * @param {object} engine - Game engine (mode, currentLevelId, levelCatalog).
 * @param {object} art - art section of the config.
 * @returns {string|null} World of the run being played.
 */
export function worldOfRun(engine, art) {
  if (engine.mode === GAME_MODES.CAMPAIGN) {
    return campaignWorld(engine.levelCatalog, engine.currentLevelId, art.worldRotation).id;
  }
  return art.modeWorlds[engine.mode] ?? null;
}
