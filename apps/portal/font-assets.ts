export const FONT_FOLDER = "fonts";

type BuiltAsset = Readonly<{ names?: readonly string[]; name?: string }>;

export function assetFileNames(asset: BuiltAsset): string {
  const names = asset.names ?? (asset.name === undefined ? [] : [asset.name]);
  const font = names.some((name) => name.endsWith(".woff2"));
  return `${font ? FONT_FOLDER : "assets"}/[name]-[hash][extname]`;
}
