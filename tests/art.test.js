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
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { GAME_MODES } from '../src/core/Constants.js';
import { hydrateModeEmblems } from '../src/ui/ModeEmblems.js';
import { PAGES_ENTRIES } from '../scripts/pages-artifact.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART_DIRECTORY = 'art';
/** Total weight the illustrations may cost a player. */
const ART_BUDGET_BYTES = 400 * 1024;
/** Hex digits of the content digest used as the art cache version. */
const ART_VERSION_LENGTH = 12;
const ORIGIN = 'https://example.test';
/** The game is served from a sub folder on the host. */
const SCOPE = `${ORIGIN}/magnashot/`;

const readText = (file) => readFileSync(join(REPO_ROOT, file), 'utf8');
const gameConfig = JSON.parse(readText('configs/game.json'));

function listFiles(directory) {
  return readdirSync(join(REPO_ROOT, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const path = `${directory}/${entry.name}`;
      return entry.isDirectory() ? listFiles(path) : [path];
    })
    .sort();
}

/**
 * Runs sw.js in a vm with a Cache Storage that remembers its entries by absolute URL.
 * @param {object} [options]
 * @param {string[]} [options.cacheKeys] - Caches that already exist.
 * @param {(url: string) => boolean} [options.isBroken] - URLs whose download fails.
 */
function loadServiceWorker({ cacheKeys = [], isBroken = () => false } = {}) {
  const listeners = {};
  const deleted = [];
  const stores = new Map(cacheKeys.map((key) => [key, new Map()]));
  const fetched = [];
  const absolute = (request) => new URL(typeof request === 'string' ? request : request.url, SCOPE).href;
  const response = (url) => ({ status: 200, url, clone: () => response(url) });
  const download = async (request) => {
    const url = absolute(request);
    fetched.push(url);
    if (isBroken(url)) {
      throw new TypeError('network down');
    }
    return response(url);
  };
  const openStore = (name) => {
    if (!stores.has(name)) {
      stores.set(name, new Map());
    }
    const entries = stores.get(name);
    return {
      addAll: async (requests) => {
        for (const request of requests) {
          entries.set(absolute(request), await download(request));
        }
      },
      add: async (request) => {
        entries.set(absolute(request), await download(request));
      },
      put: async (key, value) => {
        entries.set(absolute(key), value);
      },
      match: async (request) => entries.get(absolute(request))
    };
  };
  const context = vm.createContext({
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, handler) => {
        listeners[type] = handler;
      },
      skipWaiting: () => undefined,
      clients: { claim: () => undefined }
    },
    caches: {
      keys: async () => [...stores.keys()],
      delete: async (key) => {
        deleted.push(key);
        return stores.delete(key);
      },
      open: async (name) => openStore(name),
      match: async () => undefined
    },
    fetch: download,
    Request: class {
      constructor(url) {
        this.url = url;
      }
    },
    Response: { error: () => ({ type: 'error' }) },
    URL,
    Promise,
    Object,
    setTimeout,
    clearTimeout
  });
  vm.runInContext(readText('sw.js'), context);
  const read = (name) => vm.runInContext(name, context);
  return { listeners, stores, deleted, fetched, read };
}

async function dispatch(sw, type, event = {}) {
  const pending = [];
  let responded;
  sw.listeners[type]({
    ...event,
    waitUntil: (promise) => pending.push(promise),
    respondWith: (promise) => {
      responded = promise;
    }
  });
  await Promise.all(pending);
  return responded;
}

/** The fill that activation starts without waiting for it. */
const artFilled = (sw) => sw.read('fillArtCache()');
const artRequest = (file) => ({ method: 'GET', url: `${SCOPE}${file}` });

test('the art section of the config declares exactly the files under art/', () => {
  const { modes, worlds, themes, ranks } = gameConfig.art;
  const declared = [modes, worlds, themes, ranks].flatMap((group) => Object.values(group));
  assert.deepEqual([...declared].sort(), listFiles(ART_DIRECTORY));
});

test('every game mode has an emblem and an accent, and every arena theme of the shop a backdrop', () => {
  const ids = Object.values(GAME_MODES).sort();
  assert.deepEqual(Object.keys(gameConfig.art.modes).sort(), ids);
  assert.deepEqual(Object.keys(gameConfig.art.modeAccents).sort(), ids);
  const paidThemes = Object.entries(gameConfig.arenaThemes).filter(([, theme]) => theme.cost > 0);
  assert.deepEqual(Object.keys(gameConfig.art.themes).sort(), paidThemes.map(([id]) => id).sort());
});

test('the service worker art list is exactly art/, and none of it is in the atomic precache', () => {
  const sw = loadServiceWorker();
  const art = [...sw.read('ART_ASSETS')].map((asset) => asset.replace(/^\.\//, '')).sort();
  assert.deepEqual(art, listFiles(ART_DIRECTORY));
  assert.deepEqual([...sw.read('PRECACHE_ASSETS')].filter((asset) => asset.startsWith(`./${ART_DIRECTORY}/`)), []);
});

test('the art version is the digest of the art files', () => {
  const digest = createHash('sha256');
  for (const file of listFiles(ART_DIRECTORY)) {
    digest.update(file).update(readFileSync(join(REPO_ROOT, file)));
  }
  const expected = digest.digest('hex').slice(0, ART_VERSION_LENGTH);
  assert.equal(loadServiceWorker().read('ART_VERSION'), expected, 'set ART_VERSION in sw.js to the expected value');
});

test('the illustrations stay within their weight budget', () => {
  const total = listFiles(ART_DIRECTORY).reduce((sum, file) => sum + statSync(join(REPO_ROOT, file)).size, 0);
  assert.ok(total <= ART_BUDGET_BYTES, `${total} bytes`);
});

test('the art folder is part of the Pages artifact', () => {
  assert.ok(PAGES_ENTRIES.includes(ART_DIRECTORY));
});

test('a failing art download does not fail the install or lose the other images', async () => {
  const broken = `${SCOPE}art/modes/mode-flux.webp`;
  const sw = loadServiceWorker({ isBroken: (url) => url === broken });
  await dispatch(sw, 'install');
  await dispatch(sw, 'activate');
  await artFilled(sw);
  const cached = sw.stores.get(sw.read('ART_CACHE_NAME'));
  assert.equal(cached.size, listFiles(ART_DIRECTORY).length - 1);
  assert.equal(cached.has(broken), false);
});

test('activation does not wait for the art, keeps the current art cache and deletes older ones', async () => {
  const current = loadServiceWorker().read('ART_CACHE_NAME');
  const sw = loadServiceWorker({ cacheKeys: [current, 'magnashot-art-v0', 'other-app-art'] });
  await dispatch(sw, 'activate');
  assert.deepEqual(sw.deleted, ['magnashot-art-v0']);
  assert.ok(sw.stores.has(current));
});

test('a page load downloads only the images still missing', async () => {
  const sw = loadServiceWorker();
  await dispatch(sw, 'activate');
  await artFilled(sw);
  const downloads = () => sw.fetched.filter((url) => url.includes('/art/')).length;
  const afterFill = downloads();
  await dispatch(sw, 'fetch', { request: { method: 'GET', mode: 'navigate', url: SCOPE } });
  await artFilled(sw);
  assert.equal(downloads(), afterFill);
});

test('art is served from its cache first, and a miss is stored there and nowhere else', async () => {
  const sw = loadServiceWorker();
  const file = 'art/modes/mode-daily.webp';
  const first = await dispatch(sw, 'fetch', { request: artRequest(file) });
  assert.equal(first.status, 200);
  const downloads = sw.fetched.length;
  const second = await dispatch(sw, 'fetch', { request: artRequest(file) });
  assert.equal(second.url, `${SCOPE}${file}`);
  assert.equal(sw.fetched.length, downloads, 'a cached image is not downloaded again');
  assert.deepEqual([...sw.stores.keys()], [sw.read('ART_CACHE_NAME')]);
});

test('an image that cannot be downloaded answers with a network error', async () => {
  const sw = loadServiceWorker({ isBroken: () => true });
  const answer = await dispatch(sw, 'fetch', { request: artRequest('art/modes/mode-daily.webp') });
  assert.equal(answer.type, 'error');
});

/** A frame and the images appended to it, with just what hydrateModeEmblems touches. */
function fakeFrame(mode) {
  const images = [];
  const classes = new Set();
  const properties = new Map();
  return {
    images,
    classes,
    properties,
    dataset: { artMode: mode },
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
    style: { setProperty: (name, value) => properties.set(name, value) },
    querySelector: () => images[0] ?? null,
    append: (image) => images.push(image),
    ownerDocument: {
      createElement: () => {
        const handlers = {};
        const image = {
          handlers,
          addEventListener: (type, handler) => {
            handlers[type] = handler;
          },
          remove: () => images.splice(images.indexOf(image), 1)
        };
        return image;
      }
    }
  };
}

const rootOf = (...frames) => ({ querySelectorAll: () => frames });

test('a frame receives the accent and a decorative lazy image, once', () => {
  const frame = fakeFrame(GAME_MODES.BOSS_RUSH);
  hydrateModeEmblems(rootOf(frame), gameConfig.art);
  hydrateModeEmblems(rootOf(frame), gameConfig.art);
  assert.equal(frame.images.length, 1);
  const [image] = frame.images;
  assert.equal(image.src, gameConfig.art.modes[GAME_MODES.BOSS_RUSH]);
  assert.deepEqual([image.alt, image.loading, image.decoding], ['', 'lazy', 'async']);
  assert.equal(frame.properties.get('--mode-accent'), gameConfig.art.modeAccents[GAME_MODES.BOSS_RUSH]);
  assert.equal(frame.classes.has('has-emblem'), false, 'the emoji stays until the image is there');
  image.handlers.load();
  assert.equal(frame.classes.has('has-emblem'), true);
});

test('a failing image leaves the frame to its emoji and is tried again next time', () => {
  const frame = fakeFrame(GAME_MODES.FLUX);
  hydrateModeEmblems(rootOf(frame), gameConfig.art);
  frame.images[0].handlers.error();
  assert.equal(frame.images.length, 0);
  assert.equal(frame.classes.has('has-emblem'), false);
  hydrateModeEmblems(rootOf(frame), gameConfig.art);
  assert.equal(frame.images.length, 1);
});

test('without art in the config the frames are left alone', () => {
  const frame = fakeFrame(GAME_MODES.FLUX);
  hydrateModeEmblems(rootOf(frame), undefined);
  assert.equal(frame.images.length, 0);
  assert.doesNotThrow(() => hydrateModeEmblems(null, gameConfig.art));
});

test('every frame of the Play hub markup names a mode that has an emblem', () => {
  const modes = [...readText('index.html').matchAll(/data-art-mode="([^"]*)"/g)].map((match) => match[1]);
  assert.ok(modes.length > 0);
  assert.deepEqual(modes.filter((mode) => !gameConfig.art.modes[mode]), []);
});
