// The fonts of the menu boards (`board-fonts.ts` of the café) go into their
// own folder of the build. One header rule then serves them to a page of
// another origin (`public/_headers`), and the page of a board's screenshot
// names the same files as the Portal (`build-menu-board-screenshot.mjs`).
export const FONT_FOLDER = "fonts";

type BuiltAsset = Readonly<{ names?: readonly string[]; name?: string }>;

/** The path of an asset in the build: `assets/`, or the font folder for a font. */
export function assetFileNames(asset: BuiltAsset): string {
  const names = asset.names ?? (asset.name === undefined ? [] : [asset.name]);
  const font = names.some((name) => name.endsWith(".woff2"));
  return `${font ? FONT_FOLDER : "assets"}/[name]-[hash][extname]`;
}
