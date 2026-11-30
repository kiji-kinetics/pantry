// Writes the icon pack of a brand mark: favicons, app icons and PNG marks.
//
// The build scripts of the marks share this module. Each one makes its own
// SVG sources, and this module turns them into the same set of files.
//
// The PNG and ICO files need `sharp`. No package declares it; pnpm hoists it
// for another package.

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

function loadSharp() {
  try {
    return createRequire(path.join(root, "node_modules/.pnpm/node_modules/_"))(
      "sharp",
    );
  } catch {
    throw new Error(
      "sharp is not installed. Run `pnpm install`, or pass --no-png.",
    );
  }
}

/** An ICO file that holds PNG images. Each entry is at most 256 px wide. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.png)]);
}

/**
 * Writes the pack into `packDir` through `save(file, data)`.
 *
 * `sources` holds five square SVG texts, each `box` units wide:
 * `favicon` (round tile, large mark), `icon` (round tile), `touch` and
 * `maskable` (full squares, because the system cuts its own shape) and `mark`
 * (no tile). `ground` is the colour of the tile.
 */
export async function writeIconPack({
  packDir,
  name,
  sources,
  ground,
  box,
  save,
  withPng = true,
}) {
  await save(path.join(packDir, "favicon.svg"), sources.favicon);
  const icon = (size, maskable) => ({
    src: `icon-${maskable ? "maskable-" : ""}${size}.png`,
    sizes: `${size}x${size}`,
    type: "image/png",
    purpose: maskable ? "maskable" : "any",
  });
  const manifest = {
    name,
    short_name: name,
    icons: [icon(192), icon(512), icon(192, true), icon(512, true)],
    theme_color: ground,
    background_color: ground,
    display: "standalone",
  };
  await save(
    path.join(packDir, "site.webmanifest"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  if (!withPng) return;

  const sharp = loadSharp();
  const png = (source, size) =>
    sharp(Buffer.from(source), { density: Math.max(72, (72 * size * 2) / box) })
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toBuffer();
  const favicons = await Promise.all(
    [16, 32, 48].map(async (size) => ({
      size,
      png: await png(sources.favicon, size),
    })),
  );
  for (const { size, png: data } of favicons)
    await save(path.join(packDir, `favicon-${size}.png`), data);
  await save(path.join(packDir, "favicon.ico"), ico(favicons));
  await save(
    path.join(packDir, "apple-touch-icon.png"),
    await png(sources.touch, 180),
  );
  for (const size of [192, 512, 1024])
    await save(
      path.join(packDir, `icon-${size}.png`),
      await png(sources.icon, size),
    );
  for (const size of [192, 512])
    await save(
      path.join(packDir, `icon-maskable-${size}.png`),
      await png(sources.maskable, size),
    );
  for (const size of [64, 128, 256, 512, 1024])
    await save(
      path.join(packDir, `mark-${size}.png`),
      await png(sources.mark, size),
    );
}
