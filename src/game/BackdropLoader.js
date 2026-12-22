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
 * Loads and decodes backdrop pictures, keeping only the last few asked for. A picture that
 * cannot be loaded is forgotten, so a later request tries it again.
 */
export class BackdropLoader {
  /**
   * @param {object} options
   * @param {number} options.limit - Most pictures held at once.
   * @param {() => (HTMLImageElement|null)} [options.createImage] - Null where there are no images.
   */
  constructor({ limit, createImage = () => (typeof Image === 'function' ? new Image() : null) }) {
    this.limit = limit;
    this.createImage = createImage;
    this.entries = new Map();
  }

  /** @returns {HTMLImageElement|null} The decoded picture, or null while it is not there. */
  get(path) {
    const entry = this.entries.get(path);
    return entry?.ready ? entry.image : null;
  }

  /**
   * Starts loading a picture, or marks a held one as the most recently used.
   * @param {string} path - Picture to hold.
   * @param {() => void} [onReady] - Called once it can be drawn (now when it already can).
   */
  load(path, onReady) {
    let entry = this.entries.get(path);
    if (entry) {
      this.entries.delete(path);
    } else {
      const image = this.createImage();
      if (!image) {
        return;
      }
      entry = { image, ready: false, listeners: [] };
      image.src = path;
      this.decode(path, entry);
    }
    this.entries.set(path, entry);
    this.evict();
    if (entry.ready) {
      onReady?.();
    } else if (onReady) {
      entry.listeners.push(onReady);
    }
  }

  decode(path, entry) {
    entry.image.decode().then(
      () => {
        entry.ready = true;
        for (const listener of entry.listeners.splice(0)) {
          listener();
        }
      },
      () => {
        if (this.entries.get(path) === entry) {
          this.entries.delete(path);
        }
      }
    );
  }

  evict() {
    for (const path of this.entries.keys()) {
      if (this.entries.size <= this.limit) {
        return;
      }
      this.entries.delete(path);
    }
  }
}
