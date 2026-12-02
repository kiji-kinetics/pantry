/*
 * The image library of the demo shop. The board editor reads an image of the
 * shop at `<media base><media ID>`, so the build gives each storefront photo
 * that address too (`pantry-demo-media` in `vite.config.ts`). This file has
 * no import: the Vite config reads it in Node.
 */

/** Where the demo serves an image of the shop by its media ID. */
export const DEMO_MEDIA_BASE = "/demo-media/";

/** The media ID of a storefront photo: the same name gives the same ID. */
export function demoMediaId(name: string): string {
  let id = "";
  for (let part = 0; part < 4; part += 1) {
    // FNV-1a, with the part number as a seed: four parts give 32 hex digits.
    let hash = 0x811c9dc5 ^ part;
    for (let index = 0; index < name.length; index += 1)
      hash = Math.imul(hash ^ name.charCodeAt(index), 0x01000193);
    id += (hash >>> 0).toString(16).padStart(8, "0");
  }
  return `media_${id}`;
}
