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

/*
 * Lint rules for `npm run lint`: the recommended set, with the globals of where each file
 * runs. The game and its service worker run in the browser; the tests and the calibration
 * scripts run in Node, and the browser tests also hand functions to the page.
 */

import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'local/', '.claude/', '.codex/', '.gemini/', '.agent/', '_site/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' }
  },
  {
    files: ['src/**/*.js'],
    languageOptions: { globals: globals.browser }
  },
  {
    // Complexity and function-length guardrails enforced on refactored and clean core/UI modules.
    files: [
      'src/core/AliasSanitizer.js',
      'src/core/AudioChannel.js',
      'src/core/AudioManager.js',
      'src/core/BountiesStore.js',
      'src/core/ChapterChests.js',
      'src/core/DailyReminder.js',
      'src/core/StorageReminder.js',
      'src/core/StorageWrite.js',
      'src/core/LevelSkip.js',
      'src/core/StorageLevelSkip.js',
      'src/core/ConfigRegistry.js',
      'src/core/Constants.js',
      'src/core/I18n.js',
      'src/core/ModeUnlocks.js',
      'src/core/PlayerRank.js',
      'src/core/SeededRandom.js',
      'src/core/StorageCosmetics.js',
      'src/core/StorageRank.js',
      'src/core/StorageChests.js',
      'src/core/StorageView.js',
      'src/core/WorldGeometry.js',
      'src/core/Worlds.js',
      'src/game/BackdropLoader.js',
      'src/game/RendererBackdrop.js',
      'src/entities/Ball.js',
      'src/entities/Obstacle.js',
      'src/game/EngineGhostDuel.js',
      'src/game/EngineRoundFlow.js',
      'src/game/EngineTurnResolution.js',
      'src/game/GameEngine.js',
      'src/game/ImpactPreview.js',
      'src/game/PuzzleShareCodec.js',
      'src/game/Renderer.js',
      'src/game/RendererArena.js',
      'src/game/RendererMagnetarCharges.js',
      'src/game/RendererParticles.js',
      'src/game/RunSnapshot.js',
      'src/game/modes/MergeBehavior.js',
      'src/game/modes/MergeRenderer.js',
      'src/physics/PhysicsWorld.js',
      'src/physics/SpatialHashGrid.js',
      'src/ui/CodexView.js',
      'src/ui/ModeEmblems.js',
      'src/ui/UIChests.js',
      'src/ui/UIDailyReminder.js',
      'src/ui/UILevelSkip.js',
      'src/ui/PlayHubView.js',
      'src/ui/ProgressBackupView.js',
      'src/ui/PuzzleBuilderView.js',
      'src/ui/UICalibration.js',
      'src/ui/UIHudRefresh.js',
      'src/ui/UIInputBindings.js',
      'src/ui/UIManager.js',
      'src/ui/UIRank.js',
      'src/ui/UIStats.js',
      'src/ui/UIVersus.js',
      'src/ui/WorkshopView.js'
    ],
    rules: {
      complexity: ['error', 15],
      'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }]
    }
  },
  {
    // A classic service worker script, registered without `type: 'module'`.
    files: ['sw.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, ...globals.serviceworker } }
  },
  {
    files: ['tests/**/*.js', 'scripts/**/*.js', 'scripts/**/*.mjs', 'eslint.config.js'],
    languageOptions: { globals: globals.node }
  },
  {
    // Frozen copies of browser modules, run by the tests under Node with stubbed globals.
    files: ['tests/fixtures/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  {
    files: ['tests/browser/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  }
];
