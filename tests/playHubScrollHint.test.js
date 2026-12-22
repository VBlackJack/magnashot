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

import { syncScrollHint } from '../src/ui/PlayHubView.js';

const row = ({ scrollLeft, clientWidth = 300, scrollWidth = 500 }) => {
  const classes = new Set();
  return {
    classes,
    scrollLeft,
    clientWidth,
    scrollWidth,
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) }
  };
};
const hints = (state) => {
  const element = row(state);
  syncScrollHint(element);
  return [...element.classes].sort();
};

test('the filter row marks only the sides that still hide chips', () => {
  assert.deepEqual(hints({ scrollLeft: 0 }), ['has-more-right']);
  assert.deepEqual(hints({ scrollLeft: 100 }), ['has-more-left', 'has-more-right']);
  assert.deepEqual(hints({ scrollLeft: 200 }), ['has-more-left']);
  assert.deepEqual(hints({ scrollLeft: 0, scrollWidth: 300 }), []);
});
