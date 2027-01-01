import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

import { FONT_FOLDER, assetFileNames } from "./font-assets.ts";

const portal = dirname(fileURLToPath(import.meta.url));

export async function buildSingleFilePage({ entry, html }) {
  process.env.NODE_ENV = "production";
  const { output } = await build({
    root: portal,
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: {
      write: false,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: {
        input: entry,
        output: { format: "iife", assetFileNames },
      },
    },
  });
  const code = output.filter((file) => file.type === "chunk");
  const styles = output.filter((file) => file.fileName.endsWith(".css"));
  const fonts = output.filter((file) =>
    file.fileName.startsWith(`${FONT_FOLDER}/`),
  );
  if (
    code.length !== 1 ||
    styles.length !== 1 ||
    output.length !== 2 + fonts.length
  )
    throw new Error(
      `The page needs one script, one style sheet and fonts, not ${output
        .filter((file) => !fonts.includes(file))
        .map((file) => file.fileName)
        .join(", ")}`,
    );
  const page = html
    .replace("<style></style>", () => `<style>${styles[0].source}</style>`)
    .replace(
      "<script></script>",
      () =>
        `<script>${code[0].code.replaceAll("</script", "<\\/script")}</script>`,
    );
  return { page, fonts };
}

export function writeSingleFilePage({ directory, file, fontDirectory, built }) {
  const fontFolder = fontDirectory ?? join(directory, FONT_FOLDER);
  mkdirSync(directory, { recursive: true });
  mkdirSync(fontFolder, { recursive: true });
  writeFileSync(join(directory, file), built.page);
  for (const font of built.fonts) {
    const target = join(fontFolder, basename(font.fileName));
    if (existsSync(target)) continue;
    const part = `${target}.${String(process.pid)}.part`;
    writeFileSync(part, font.source);
    renameSync(part, target);
  }
}
