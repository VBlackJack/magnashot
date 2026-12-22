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
 * The illustrated emblem of a mode. An element marked data-art-mode is a fixed-size frame
 * that holds the emoji of the mode; the image is laid over it and takes its place once
 * loaded, so a missing or failing image leaves the emoji and moves nothing.
 */

const FRAME_SELECTOR = '[data-art-mode]';
const IMAGE_CLASS = 'mode-emblem';
const LOADED_CLASS = 'has-emblem';
const ACCENT_PROPERTY = '--mode-accent';

function createEmblem(frame, path) {
  const image = frame.ownerDocument.createElement('img');
  image.className = IMAGE_CLASS;
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.addEventListener('load', () => frame.classList.add(LOADED_CLASS));
  image.addEventListener('error', () => {
    frame.classList.remove(LOADED_CLASS);
    image.remove();
  });
  image.src = path;
  return image;
}

/**
 * Puts the emblem and accent colour of its mode in every frame under root. Safe to call
 * again: a frame keeps its image, and one whose image failed tries again.
 * @param {ParentNode|null|undefined} root - Element that holds the frames.
 * @param {{modes?: Object<string, string>, modeAccents?: Object<string, string>}|undefined} art - `art` of the game config.
 */
export function hydrateModeEmblems(root, art) {
  for (const frame of root?.querySelectorAll?.(FRAME_SELECTOR) ?? []) {
    const mode = frame.dataset.artMode;
    const accent = art?.modeAccents?.[mode];
    if (accent) {
      frame.style.setProperty(ACCENT_PROPERTY, accent);
    }
    const path = art?.modes?.[mode];
    if (path && !frame.querySelector(`.${IMAGE_CLASS}`)) {
      frame.append(createEmblem(frame, path));
    }
  }
}
