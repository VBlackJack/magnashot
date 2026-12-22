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

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { CHEST_STATUS } from '../src/core/ChapterChests.js';
import { i18n } from '../src/core/I18n.js';
import { uiChestMethods } from '../src/ui/UIChests.js';

i18n.dictionaries.set('en', JSON.parse(fs.readFileSync('./locales/en.json', 'utf8')));
i18n.currentLocale = 'en';

function fakeElement() {
  const classes = new Set();
  return {
    children: [],
    dataset: {},
    style: {},
    textContent: '',
    classList: {
      add: (name) => classes.add(name),
      contains: (name) => classes.has(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name))
    },
    set className(value) {
      classes.clear();
      value.split(' ').forEach((name) => classes.add(name));
    },
    get className() { return [...classes].join(' '); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute() {}
  };
}

/** A track over one chapter whose stored chest statuses can change between two calls. */
function fakeMap({ stars = 0, statuses, claim = () => null }) {
  const view = () => ({
    stars,
    maxStars: 100,
    chests: statuses.map((status, index) => ({ index, status, threshold: 40 + index, reward: 50 }))
  });
  const messages = [];
  const ui = {
    ...uiChestMethods,
    levelsChapterIndex: 0,
    elements: { levelsChests: fakeElement() },
    engine: { levelCatalog: { listChapters: () => [{ firstId: 1 }] } },
    storageManager: { describeChapterChests: view, claimChapterChests: claim, listReadyChests: () => [] },
    showChestMessage: (text) => messages.push(text),
    refresh: () => {}
  };
  const previous = globalThis.document;
  globalThis.document = { createElement: fakeElement };
  try {
    ui.renderChapterChests({ firstId: 1 });
  } finally {
    globalThis.document = previous;
  }
  const tap = (index) => ui.handleChestClick({
    target: { closest: () => ui.elements.levelsChests.children[index] }
  });
  return { ui, messages, tap, buttons: ui.elements.levelsChests.children };
}

test('redrawing a chest keeps the classes it did not set', () => {
  const statuses = [CHEST_STATUS.READY];
  const { ui, buttons } = fakeMap({ statuses });
  buttons[0].classList.add('pad-focus');
  statuses[0] = CHEST_STATUS.OPENED;
  ui.syncChests();
  assert.deepEqual(buttons[0].className.split(' ').sort(), ['chest', 'chest--opened', 'pad-focus']);
});

test('a chest already opened elsewhere is redrawn when tapped or claimed', () => {
  for (const claim of [() => ({ count: 0, coins: 0 }), null]) {
    const statuses = [CHEST_STATUS.READY];
    const { buttons, tap } = fakeMap({ statuses, claim: claim ?? undefined });
    buttons[0].dataset.chest = '0';
    if (claim) {
      // The view still says ready while the claim finds nothing to open.
      let isRead = false;
      const original = statuses[0];
      Object.defineProperty(statuses, 0, {
        get: () => { const value = isRead ? CHEST_STATUS.OPENED : original; isRead = true; return value; }
      });
    } else {
      statuses[0] = CHEST_STATUS.OPENED;
    }
    tap(0);
    assert.ok(buttons[0].classList.contains('chest--opened'));
  }
});

test('a refused claim says that storage is full', () => {
  const claim = () => ({ count: 0, coins: 0, isStorageFull: true });
  const { tap, messages } = fakeMap({ statuses: [CHEST_STATUS.READY], claim });
  tap(0);
  assert.deepEqual(messages, [i18n.t('modals.settings.progress.status.quotaExceeded')]);
});

test('a locked chest says how many stars are missing, in the singular for one', () => {
  const { tap, messages } = fakeMap({ stars: 39, statuses: [CHEST_STATUS.LOCKED, CHEST_STATUS.LOCKED] });
  tap(0);
  tap(1);
  assert.deepEqual(messages, [
    '1 more star in this chapter opens this chest.',
    '2 more stars in this chapter open this chest.'
  ]);
});
