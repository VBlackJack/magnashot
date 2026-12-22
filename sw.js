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

const APP_VERSION = '1.36.1';
const CACHE_NAME = `magnashot-cache-v${APP_VERSION}`;
// Illustrations have their own cache, so a game release does not download them again. The
// version is a digest of the files under art/ (tests/pwa.test.js prints the expected one).
const ART_VERSION = '6504ff37ec55';
const ART_CACHE_NAME = `magnashot-art-v${ART_VERSION}`;

// The service worker cannot read configs/*.json before it has a cache, so its
// tuning lives here as named constants.
const NETWORK_TIMEOUT_MS = 4000;
const NAVIGATION_FALLBACK_URL = './index.html';
// Only caches created by this app (current and legacy names) are cleaned up: the
// origin is shared with other apps whose Cache Storage must stay untouched.
const OWN_CACHE_PREFIXES = Object.freeze(['magnashot-cache-', 'flux-spheres-cache-', 'magnet-balls-cache-', 'magnashot-art-']);
const CACHE_MATCH_OPTIONS = Object.freeze({ ignoreSearch: true });
const HTTP_STATUS_OK = 200;
// The host lets browsers reuse files for minutes without asking (GitHub Pages sends
// max-age=600). Right after a deploy that mixes a new page with old scripts, styles and
// texts, so every network request revalidates, and the install skips the HTTP cache.
const NETWORK_FETCH_OPTIONS = Object.freeze({ cache: 'no-cache' });
const PRECACHE_FETCH_OPTIONS = Object.freeze({ cache: 'reload' });

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/logo-mark.svg',
  './icons/logo-banner.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './styles/main.css',
  './styles/modals.css',
  './styles/rewards.css',
  './styles/responsive.css',
  './styles/versus.css',
  './styles/art.css',
  './src/main.js',
  './src/core/AliasSanitizer.js',
  './src/core/AudioManager.js',
  './src/core/BountiesStore.js',
  './src/core/MusicEngine.js',
  './src/core/ConfigRegistry.js',
  './src/core/GamepadInput.js',
  './src/core/ModeConfig.js',
  './src/core/ModeUnlocks.js',
  './src/core/PlayerStats.js',
  './src/core/ShotTimeline.js',
  './src/core/StorageView.js',
  './src/core/AudioChannel.js',
  './src/core/Constants.js',
  './src/core/I18n.js',
  './src/core/installMethods.js',
  './src/core/SeededRandom.js',
  './src/core/StorageManager.js',
  './src/core/StorageCosmetics.js',
  './src/core/PlayerRank.js',
  './src/core/Worlds.js',
  './src/core/ChapterChests.js',
  './src/core/DailyReminder.js',
  './src/core/StorageReminder.js',
  './src/core/StorageWrite.js',
  './src/core/LevelSkip.js',
  './src/core/StorageLevelSkip.js',
  './src/core/StorageRank.js',
  './src/core/StorageChests.js',
  './src/core/StorageMigrations.js',
  './src/core/WorldGeometry.js',
  './src/entities/Ball.js',
  './src/entities/Obstacle.js',
  './src/entities/ParticleSystem.js',
  './src/game/DailyShare.js',
  './src/game/PuzzleShareCodec.js',
  './src/game/WeeklyFlux.js',
  './src/game/Bounties.js',
  './src/game/GhostCodec.js',
  './src/game/GhostDuel.js',
  './src/game/EngineGhostDuel.js',
  './src/game/BotBrain.js',
  './src/game/EngineVersus.js',
  './src/game/VersusMatch.js',
  './src/game/VersusRules.js',
  './src/game/MagnetarRules.js',
  './src/game/EngineMagnetar.js',
  './src/game/SagMeter.js',
  './src/game/EngineProgress.js',
  './src/game/GameEngine.js',
  './src/game/EngineModes.js',
  './src/game/EngineBoard.js',
  './src/game/EngineLauncher.js',
  './src/game/EngineDiscovery.js',
  './src/game/EngineControls.js',
  './src/game/EngineTurnResolution.js',
  './src/game/EngineRoundFlow.js',
  './src/game/EnginePulse.js',
  './src/game/GameLoop.js',
  './src/game/ImpactPreview.js',
  './src/game/Renderer.js',
  './src/game/RendererArena.js',
  './src/game/RendererMagnetarCharges.js',
  './src/game/RendererParticles.js',
  './src/game/BackdropLoader.js',
  './src/game/RendererBackdrop.js',
  './src/game/Resonance.js',
  './src/game/RunSnapshot.js',
  './src/game/BoardHeight.js',
  './src/game/Discovery.js',
  './src/game/LevelCatalog.js',
  './src/game/SpecialBallController.js',
  './src/game/layouts/FluxStageGenerator.js',
  './src/game/layouts/LayoutGenerators.js',
  './src/game/layouts/ShapeGenerator.js',
  './src/game/modes/ConvoyBehavior.js',
  './src/game/modes/HexGridBehavior.js',
  './src/game/modes/MergeBehavior.js',
  './src/game/modes/MergeRenderer.js',
  './src/game/modes/MergeEvents.js',
  './src/game/modes/MergeContracts.js',
  './src/game/modes/MergeSpecials.js',
  './src/game/modes/ModeBehavior.js',
  './src/game/modes/OrbitalBehavior.js',
  './src/game/modes/PinballBehavior.js',
  './src/game/modes/SlingshotBehavior.js',
  './src/game/modes/index.js',
  './src/physics/PhysicsWorld.js',
  './src/physics/SpatialHashGrid.js',
  './src/ui/CanvasInput.js',
  './src/ui/CodexView.js',
  './src/ui/ModeEmblems.js',
  './src/ui/FluxPerkView.js',
  './src/ui/UIGamepad.js',
  './src/ui/PlayHubView.js',
  './src/ui/PuzzleBuilderView.js',
  './src/ui/PulseDriver.js',
  './src/ui/UICalibration.js',
  './src/ui/RhythmCalibration.js',
  './src/ui/UIGhostDuel.js',
  './src/ui/LevelSelectView.js',
  './src/ui/UIHelpers.js',
  './src/ui/UIHudRefresh.js',
  './src/ui/UIInputBindings.js',
  './src/ui/LocalInput.js',
  './src/ui/UIManager.js',
  './src/ui/UIModals.js',
  './src/ui/UISettingsControls.js',
  './src/ui/ProgressBackupView.js',
  './src/core/ProgressBackup.js',
  './src/ui/UIStats.js',
  './src/ui/UIRank.js',
  './src/ui/UIChests.js',
  './src/ui/UIDailyReminder.js',
  './src/ui/UILevelSkip.js',
  './src/ui/UIVersus.js',
  './src/ui/UIVersusLocal.js',
  './src/ui/VersusHud.js',
  './src/ui/WorkshopView.js',
  './configs/audio.json',
  './configs/balls.json',
  './configs/campaign.json',
  './configs/campaignTuning.json',
  './configs/flux.json',
  './configs/fluxShapeTuning.json',
  './configs/game.json',
  './configs/levels.json',
  './configs/modes.json',
  './configs/obstacles.json',
  './configs/physics.json',
  './locales/en.json',
  './locales/fr.json'
];

// Not part of the atomic install: one failed image must never stop the game from installing.
// Filled in the background after activation, and served cache first.
const ART_ASSETS = [
  './art/modes/mode-blitz.webp',
  './art/modes/mode-boss-rush.webp',
  './art/modes/mode-campaign.webp',
  './art/modes/mode-cascade.webp',
  './art/modes/mode-classic.webp',
  './art/modes/mode-convoy.webp',
  './art/modes/mode-daily.webp',
  './art/modes/mode-endless.webp',
  './art/modes/mode-flux.webp',
  './art/modes/mode-hex-grid.webp',
  './art/modes/mode-merge.webp',
  './art/modes/mode-orbital.webp',
  './art/modes/mode-pinball.webp',
  './art/modes/mode-puzzle.webp',
  './art/modes/mode-slingshot.webp',
  './art/modes/mode-versus.webp',
  './art/ranks/rank-1.webp',
  './art/ranks/rank-10.webp',
  './art/ranks/rank-2.webp',
  './art/ranks/rank-3.webp',
  './art/ranks/rank-4.webp',
  './art/ranks/rank-5.webp',
  './art/ranks/rank-6.webp',
  './art/ranks/rank-7.webp',
  './art/ranks/rank-8.webp',
  './art/ranks/rank-9.webp',
  './art/themes/theme-cryo.webp',
  './art/themes/theme-forge.webp',
  './art/themes/theme-synthwave.webp',
  './art/worlds/world-drift.webp',
  './art/worlds/world-ember.webp',
  './art/worlds/world-glacier.webp',
  './art/worlds/world-prism.webp',
  './art/worlds/world-singularity.webp',
  './art/worlds/world-storm.webp',
  './art/worlds/world-verdant.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS.map((url) => new Request(url, PRECACHE_FETCH_OPTIONS))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== ART_CACHE_NAME && OWN_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)))
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
  // Deliberately outside waitUntil: pages must not wait for the art to be downloaded.
  fillArtCache();
});

let artFill = null;

async function addMissingArt() {
  const cache = await caches.open(ART_CACHE_NAME);
  await Promise.all(
    ART_ASSETS.map(async (asset) => {
      try {
        if (!(await cache.match(asset))) {
          await cache.add(new Request(asset, PRECACHE_FETCH_OPTIONS));
        }
      } catch {
        // Offline, a missing file or a full disk: the next page load tries again.
      }
    })
  );
}

/** Downloads the illustrations that are not cached yet; never rejects. */
function fillArtCache() {
  if (!artFill) {
    artFill = addMissingArt()
      .catch(() => undefined)
      .finally(() => {
        artFill = null;
      });
  }
  return artFill;
}

/** Art paths are matched by suffix: the game may be served from a sub folder. */
function isArtRequest(url) {
  return ART_ASSETS.some((asset) => url.pathname.endsWith(asset.slice(1)));
}

async function respondArtCacheFirst(request) {
  const cache = await caches.open(ART_CACHE_NAME);
  const cached = await cache.match(request, CACHE_MATCH_OPTIONS);
  if (cached) {
    return cached;
  }
  try {
    const response = await fetch(request, NETWORK_FETCH_OPTIONS);
    if (response.status === HTTP_STATUS_OK) {
      const cacheKey = new URL(request.url);
      cacheKey.search = '';
      await cache.put(cacheKey.href, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    return Response.error();
  }
}

async function matchCached(request) {
  const cached = await caches.match(request, CACHE_MATCH_OPTIONS);
  if (cached) {
    return cached;
  }
  if (request.mode === 'navigate') {
    return caches.match(NAVIGATION_FALLBACK_URL, CACHE_MATCH_OPTIONS);
  }
  return undefined;
}

/**
 * Network first, but a slow network does not hold the page hostage: after
 * NETWORK_TIMEOUT_MS the cached copy is served if there is one.
 */
async function respondNetworkFirst(request, networkFetch) {
  let timeoutId = null;
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([networkFetch, timeout]);
    if (response) {
      return response;
    }
  } catch {
    // Offline or network error: fall through to the cache.
  } finally {
    clearTimeout(timeoutId);
  }
  const cached = await matchCached(request);
  if (cached) {
    return cached;
  }
  try {
    return await networkFetch;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return;
  }
  if (isArtRequest(new URL(request.url))) {
    event.respondWith(respondArtCacheFirst(request));
    return;
  }
  if (request.mode === 'navigate') {
    event.waitUntil(fillArtCache());
  }
  const networkFetch = fetch(request, NETWORK_FETCH_OPTIONS);
  // Clone synchronously, before the page can start reading the body, and keep
  // the worker alive until the cache write has finished.
  const cacheUpdate = networkFetch
    .then((response) => {
      if (!response || response.status !== HTTP_STATUS_OK) {
        return undefined;
      }
      const copy = response.clone();
      // Reads use ignoreSearch, so store one entry per path instead of one per query string.
      const cacheKey = new URL(request.url);
      cacheKey.search = '';
      return caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey.href, copy));
    })
    .catch(() => undefined);
  event.waitUntil(cacheUpdate);
  event.respondWith(respondNetworkFirst(request, networkFetch));
});
