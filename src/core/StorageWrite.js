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
 * Writes a value that must survive a reload to count. When browser storage refuses it, the
 * previous value is put back, so nothing that depends on the write can go ahead.
 * @param {import('./StorageManager.js').StorageManager} storage
 * @param {string} shortKey
 * @param {string} value
 * @returns {boolean} True when the value was persisted.
 */
export function persistOrRevert(storage, shortKey, value) {
  const previous = storage.safeGetItem(shortKey);
  if (storage.safeSetItem(shortKey, value)) {
    return true;
  }
  const fullKey = storage.buildKey(shortKey);
  if (previous === null) {
    storage.memoryFallback.delete(fullKey);
  } else {
    storage.memoryFallback.set(fullKey, previous);
  }
  return false;
}
