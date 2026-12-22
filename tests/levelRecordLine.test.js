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

import { i18n } from '../src/core/I18n.js';
import { describeLevelBest } from '../src/ui/LevelSelectView.js';

i18n.dictionaries.set('en', JSON.parse(fs.readFileSync('./locales/en.json', 'utf8')));
i18n.currentLocale = 'en';

const stats = { since: 1, levels: { 3: { a: 4, f: 4 } } };

test('a level record says whether an uncleared level was tried', () => {
  assert.equal(describeLevelBest(1200, 3, { playerStats: stats, unlockedLevel: 4 }), 'Best: 1,200');
  assert.equal(describeLevelBest(0, 3, { playerStats: stats, unlockedLevel: 4 }), 'Not cleared yet');
  assert.equal(describeLevelBest(0, 4, { playerStats: stats, unlockedLevel: 4 }), 'Not played yet');
});

test('a progress without statistics does not claim the level was never played', () => {
  const none = { since: 0, levels: {} };
  assert.equal(describeLevelBest(0, 4, { playerStats: none, unlockedLevel: 4 }), 'Not cleared yet');
  assert.equal(describeLevelBest(0, 1, { playerStats: none, unlockedLevel: 1 }), 'Not played yet');
});
