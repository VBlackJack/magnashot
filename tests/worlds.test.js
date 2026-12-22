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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ARENA_THEMES, ARENA_THEMES_ORDER, GAME_MODES } from '../src/core/Constants.js';
import { campaignWorld, nextWorldId, openedWorld, worldOfRun } from '../src/core/Worlds.js';
import { LevelCatalog } from '../src/game/LevelCatalog.js';
import { BackdropLoader } from '../src/game/BackdropLoader.js';
import { Renderer } from '../src/game/Renderer.js';
import { fitBackdrop } from '../src/game/RendererBackdrop.js';
import { StorageManager } from '../src/core/StorageManager.js';
import { engineModeMethods } from '../src/game/EngineModes.js';
import { buildLevelIntroText } from '../src/ui/UIHelpers.js';

const readJson = (name) => JSON.parse(readFileSync(new URL(`../configs/${name}.json`, import.meta.url), 'utf8'));
const gameConfig = readJson('game');
const { art } = gameConfig;
const rotation = art.worldRotation;

/** A catalog with the chapters of the shipped campaign: the tutorial, then chapters of 40. */
const TUTORIAL_LEVELS = 24;
const CHAPTER_SIZE = 40;
const firstLevelOfChapter = (index) => (index === 0 ? 1 : TUTORIAL_LEVELS + 1 + (index - 1) * CHAPTER_SIZE);
const catalog = {
  chapterIndexOf: (id) => (id <= TUTORIAL_LEVELS ? 0 : Math.floor((id - TUTORIAL_LEVELS - 1) / CHAPTER_SIZE) + 1),
  listChapters: () => Array.from({ length: 21 }, (_, index) => ({ index, firstId: firstLevelOfChapter(index) }))
};

test('the campaign goes through the seven worlds in order, three chapters each', () => {
  assert.deepEqual(rotation.order, ['drift', 'ember', 'glacier', 'prism', 'verdant', 'storm', 'singularity']);
  const perChapter = Array.from({ length: 21 }, (_, chapter) => campaignWorld(catalog, firstLevelOfChapter(chapter), rotation).id);
  assert.deepEqual(perChapter, rotation.order.flatMap((id) => [id, id, id]));
  assert.equal(campaignWorld(catalog, firstLevelOfChapter(3), rotation).number, 2);
  assert.equal(nextWorldId('singularity', rotation), 'drift');
});

test('only the first level of a new world opens it', () => {
  assert.deepEqual(openedWorld(catalog, firstLevelOfChapter(3), rotation), { id: 'ember', number: 2 });
  assert.equal(openedWorld(catalog, 1, rotation), null);
  assert.equal(openedWorld(catalog, firstLevelOfChapter(3) + 1, rotation), null);
  assert.equal(openedWorld(catalog, firstLevelOfChapter(4), rotation), null);
});

test('the shipped level catalog changes world where the rotation says', () => {
  const campaign = readJson('campaign');
  const levels = readJson('levels');
  const real = new LevelCatalog({ campaignConfig: campaign, levelsConfig: levels });
  const chapters = real.listChapters();
  assert.equal(chapters.length, rotation.order.length * rotation.chaptersPerWorld);
  assert.equal(chapters[3].firstId, firstLevelOfChapter(3));
});

test('every mode but the campaign and the duel has a fixed world', () => {
  const expected = Object.values(GAME_MODES).filter((mode) => mode !== GAME_MODES.CAMPAIGN && mode !== GAME_MODES.VERSUS);
  assert.deepEqual(Object.keys(art.modeWorlds).sort(), expected.sort());
  assert.deepEqual(Object.values(art.modeWorlds).filter((id) => !art.worlds[id]), []);
  assert.deepEqual(Object.keys(art.worlds).sort(), [...rotation.order].sort());
  assert.deepEqual(Object.keys(art.worldLooks).sort(), [...rotation.order].sort());
  assert.deepEqual(Object.keys(art.themeLooks).sort(), Object.keys(art.themes).sort());
  assert.equal(worldOfRun({ mode: GAME_MODES.FLUX }, art), art.modeWorlds.flux);
  assert.equal(worldOfRun({ mode: GAME_MODES.CAMPAIGN, currentLevelId: firstLevelOfChapter(6), levelCatalog: catalog }, art), 'glacier');
});

test('the level that opens a world says its name in the banner', () => {
  const translate = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
  const intro = { levelId: 105, summary: { id: 105, isGenerated: false, nameKey: 'x' }, maxShots: 20 };
  assert.ok(!buildLevelIntroText(intro, translate).includes('worlds.intro'));
  const text = buildLevelIntroText({ ...intro, world: { id: 'ember', number: 2 } }, translate);
  assert.ok(text.startsWith('worlds.intro {"number":2,"name":"worlds.names.ember"} '), text);
});

/** Images whose decoding the test settles by hand. */
function fakeImages() {
  const created = [];
  const createImage = () => {
    const image = { naturalWidth: 800, naturalHeight: 1200 };
    image.decode = () => new Promise((resolve, reject) => Object.assign(image, { resolve, reject }));
    created.push(image);
    return image;
  };
  return { created, createImage };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the loader keeps two pictures and tries a failed one again', async () => {
  const { created, createImage } = fakeImages();
  const loader = new BackdropLoader({ limit: 2, createImage });
  let ready = 0;
  loader.load('a', () => ready++);
  assert.equal(loader.get('a'), null);
  created[0].resolve();
  await settle();
  assert.equal(ready, 1);
  assert.equal(loader.get('a'), created[0]);
  loader.load('b');
  loader.load('a');
  loader.load('c');
  assert.deepEqual([...loader.entries.keys()], ['a', 'c']);
  created[2].reject(new Error('offline'));
  await settle();
  assert.deepEqual([...loader.entries.keys()], ['a']);
  loader.load('c');
  assert.equal(created.length, 4);
});

test('without images in the environment nothing is loaded', () => {
  const loader = new BackdropLoader({ limit: 2, createImage: () => null });
  loader.load('a', () => assert.fail('never ready'));
  assert.equal(loader.get('a'), null);
});

function recordingCanvas(log) {
  const gradient = { addColorStop: (stop, color) => log.push(['stop', color]) };
  const ctx = new Proxy({}, {
    get: (target, name) => target[name] ?? ((...args) => {
      log.push([name, ...args]);
      return String(name).startsWith('create') ? gradient : undefined;
    }),
    set: (target, name, value) => {
      log.push([name, value]);
      return true;
    }
  });
  return { width: 470, height: 820, getContext: () => ctx, getBoundingClientRect: () => ({ width: 470, height: 820 }) };
}

function arenaRenderer(themeId, options = {}) {
  const log = [];
  const images = fakeImages();
  const loader = new BackdropLoader({ limit: art.backdrop.cacheLimit, createImage: images.createImage });
  const renderer = new Renderer(recordingCanvas(log), gameConfig, readJson('balls'), readJson('obstacles'), {
    modesConfig: readJson('modes'),
    backdropLoader: loader,
    ...options
  });
  renderer.createLayerCanvas = () => recordingCanvas(log);
  renderer.setArenaTheme(themeId);
  return { renderer, log, loader, images: images.created };
}

/** What one frame does about the backdrop, without the board itself. */
function frame(renderer, engine) {
  renderer.syncBackdrop(engine);
  if (renderer.staticLayerDirty) {
    renderer.buildStaticLayer();
  }
  renderer.requestBackdrop();
}

const drawnImages = (log) => log.filter(([name]) => name === 'drawImage');
const fluxRun = { mode: GAME_MODES.FLUX };

test('the picture is asked for after the first frame, painted once decoded, then the next one is loaded', async () => {
  const { renderer, log, loader, images } = arenaRenderer(ARENA_THEMES.WORLD);
  const accents = [];
  renderer.onBackdropChange = (accent) => accents.push(accent);
  renderer.syncBackdrop(fluxRun);
  renderer.buildStaticLayer();
  assert.equal(images.length, 0, 'nothing is downloaded before a frame is drawn');
  renderer.requestBackdrop();
  assert.equal(images[0].src, art.worlds.prism);
  assert.deepEqual(drawnImages(log), []);
  assert.equal(renderer.staticLayerDirty, false);
  images[0].resolve();
  await settle();
  assert.equal(renderer.staticLayerDirty, true);
  assert.equal(images[1].src, art.worlds.verdant, 'the next world is preloaded');
  log.length = 0;
  frame(renderer, fluxRun);
  const [[, image, x, y, width, height]] = drawnImages(log);
  assert.equal(image, images[0]);
  assert.ok(Math.abs(width - renderer.logicalWidth) < 0.001, 'the sides of the picture stay on the board');
  assert.ok(Math.abs(y + height - renderer.logicalHeight) < 0.001, 'anchored to the bottom');
  assert.equal(x, (renderer.logicalWidth - width) / 2);
  const look = art.worldLooks.prism;
  for (const value of [look.scrimColor, ...Object.values(look.palette)]) {
    assert.ok(log.some((entry) => entry.includes(value)), `${value} is never drawn`);
  }
  assert.deepEqual(accents, [look.accent]);
  assert.equal(loader.entries.size, art.backdrop.cacheLimit);
});

test('a picture is squeezed a little, then shrunk, so that its sides stay on the board', () => {
  const picture = { naturalWidth: 800, naturalHeight: 1200 };
  const limits = art.backdrop;
  for (const [width, height] of [[470, 820], [470, 930], [470, 1100], [470, 600]]) {
    const fit = fitBackdrop(picture, width, height, limits);
    const squeeze = (fit.width / fit.height) / (picture.naturalWidth / picture.naturalHeight);
    assert.ok(fit.width <= width / (1 - 2 * limits.maxSideCrop) + 0.001, `${width}x${height} crops the sides`);
    assert.ok(fit.width >= width - 0.001, `${width}x${height} leaves a gap at the side`);
    assert.ok(squeeze >= 1 - limits.maxSqueeze - 0.001 && squeeze <= 1.001, `${width}x${height}: ${squeeze}`);
  }
  // A board wider than the picture is covered as before, without any squeeze.
  assert.deepEqual(fitBackdrop(picture, 470, 600, limits), { width: 470, height: 705 });
});

test('a paid theme paints its own picture and keeps its palette', async () => {
  const { renderer, log, images } = arenaRenderer('cryoLab');
  frame(renderer, fluxRun);
  images[0].resolve();
  await settle();
  log.length = 0;
  frame(renderer, fluxRun);
  assert.equal(images[0].src, art.themes.cryoLab);
  assert.equal(images.length, 1);
  assert.equal(drawnImages(log).length, 1);
  assert.ok(log.some((entry) => entry.includes(gameConfig.arenaThemes.cryoLab.wallColor)));
});

test('no picture in high contrast, with the setting off, on lite or duel boards, or in Deep Space', () => {
  const cases = {
    highContrast: (renderer) => renderer.setHighContrast(true),
    settingOff: (renderer) => renderer.setIllustratedBackdrops(false)
  };
  for (const [name, setUp] of Object.entries(cases)) {
    const { renderer, images } = arenaRenderer(ARENA_THEMES.WORLD);
    setUp(renderer);
    frame(renderer, fluxRun);
    assert.equal(images.length, 0, name);
  }
  const lite = arenaRenderer(ARENA_THEMES.WORLD, { lite: true });
  frame(lite.renderer, fluxRun);
  const duel = arenaRenderer(ARENA_THEMES.WORLD);
  frame(duel.renderer, { mode: GAME_MODES.CLASSIC, versus: {} });
  const plain = arenaRenderer(ARENA_THEMES.DEEP_SPACE);
  frame(plain.renderer, fluxRun);
  assert.deepEqual([lite.images.length, duel.images.length, plain.images.length], [0, 0, 0]);
});

test('the World arena adds no ambient layer of its own', () => {
  const { renderer, log } = arenaRenderer(ARENA_THEMES.WORLD);
  log.length = 0;
  renderer.drawAnimatedArenaAmbient(renderer.ctx, renderer.logicalWidth, renderer.logicalHeight, 1000);
  assert.deepEqual(log, []);
});

test('turning high contrast on drops a painted picture', async () => {
  const { renderer, log, images } = arenaRenderer(ARENA_THEMES.WORLD);
  frame(renderer, fluxRun);
  images[0].resolve();
  await settle();
  frame(renderer, fluxRun);
  renderer.setHighContrast(true);
  log.length = 0;
  frame(renderer, fluxRun);
  assert.deepEqual(drawnImages(log), []);
});

function createStorage(values = {}) {
  const storage = new StorageManager();
  storage.storageConfig = gameConfig.storage;
  storage.defaultsConfig = gameConfig.defaults;
  for (const [key, value] of Object.entries(values)) {
    storage.safeSetItem(gameConfig.storage.keys[key], value);
  }
  return storage;
}

test('World is the arena of a player who never chose one, and Deep Space stays chosen', () => {
  assert.equal(ARENA_THEMES_ORDER[0], ARENA_THEMES.WORLD);
  assert.equal(createStorage().getActiveArenaTheme(), ARENA_THEMES.WORLD);
  assert.equal(createStorage({ activeArenaTheme: 'deepSpace' }).getActiveArenaTheme(), ARENA_THEMES.DEEP_SPACE);
  const storage = createStorage();
  assert.ok(storage.isArenaThemeUnlocked('world') && storage.isArenaThemeUnlocked('deepSpace'));
});

test('World does not count as a collected cosmetic', () => {
  // One ball style, one arena and one laser trail are free, as before.
  assert.equal(createStorage().getUnlockedCosmeticCount(), 3);
});

test('illustrated backdrops are on until turned off, and stay out of the progress backup', () => {
  const storage = createStorage();
  assert.equal(storage.getIllustratedBackdrops(), true);
  storage.setIllustratedBackdrops(false);
  assert.equal(storage.getIllustratedBackdrops(), false);
  assert.equal('illustratedBackdrops' in gameConfig.storage.progressBackup.fields, false);
});

test('the engine puts the world in the intro of the level that opens it', () => {
  const introOf = (levelId) =>
    engineModeMethods.buildLevelIntro.call(
      {
        storageManager: { getLevelStats: () => ({}), getDiscoveries: () => ({}) },
        introducedLevelIds: new Set(),
        gameConfig,
        levelCatalog: { ...catalog, summarize: (id) => ({ id }) },
        shotsRemaining: 20
      },
      { id: levelId }
    );
  // Level 105 is the first one of chapter 3, where the second world starts.
  assert.deepEqual(introOf(firstLevelOfChapter(3)).world, { id: 'ember', number: 2 });
  assert.equal('world' in introOf(firstLevelOfChapter(3) + 1), false);
});

test('without art in the config, a level has no world', () => {
  assert.equal(campaignWorld(catalog, 105, undefined), null);
  assert.equal(openedWorld(catalog, firstLevelOfChapter(3), undefined), null);
  const intro = engineModeMethods.buildLevelIntro.call(
    {
      storageManager: { getLevelStats: () => ({}), getDiscoveries: () => ({}) },
      introducedLevelIds: new Set(),
      gameConfig: { ...gameConfig, art: undefined },
      levelCatalog: { ...catalog, summarize: (id) => ({ id }) },
      shotsRemaining: 20
    },
    { id: firstLevelOfChapter(3) }
  );
  assert.equal('world' in intro, false);
});

test('a picture that failed is asked for again on the next level, once', async () => {
  const { renderer, images } = arenaRenderer(ARENA_THEMES.WORLD);
  const run = (levelId) => ({ mode: GAME_MODES.CAMPAIGN, currentLevelId: levelId, levelCatalog: catalog });
  frame(renderer, run(1));
  images[0].reject(new Error('offline'));
  await settle();
  frame(renderer, run(1));
  assert.equal(images.length, 1, 'no retry loop within a level');
  frame(renderer, run(2));
  frame(renderer, run(2));
  assert.equal(images.length, 2);
  assert.equal(images[1].src, images[0].src);
});

test('forced colours drop the picture', () => {
  const { renderer, images } = arenaRenderer(ARENA_THEMES.WORLD);
  renderer.forcedColorsQuery = { matches: true };
  frame(renderer, fluxRun);
  assert.equal(images.length, 0);
});
