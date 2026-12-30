#!/usr/bin/env node
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MENU_BOARD_SCREENSHOT_INPUT,
  MENU_BOARD_SCREENSHOT_PAGE,
} from "@kiji-kinetics/cafe-control-api";
import { build } from "vite";

import { FONT_FOLDER, assetFileNames } from "./font-assets.ts";

const portal = dirname(fileURLToPath(import.meta.url));
const source = join(portal, "src/menu-board-screenshot");
const directory = process.argv[2];
if (directory === undefined)
  throw new Error(
    "Name a directory: build-menu-board-screenshot.mjs <directory>",
  );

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
      input: join(source, "main.tsx"),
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

const page = readFileSync(join(source, "page.html"), "utf8")
  .replace("%INPUT%", MENU_BOARD_SCREENSHOT_INPUT)
  .replace("<style></style>", () => `<style>${styles[0].source}</style>`)
  .replace(
    "<script></script>",
    () =>
      `<script>${code[0].code.replaceAll("</script", "<\\/script")}</script>`,
  );
const fontDirectory = process.argv[3] ?? join(directory, FONT_FOLDER);
mkdirSync(directory, { recursive: true });
mkdirSync(fontDirectory, { recursive: true });
writeFileSync(join(directory, MENU_BOARD_SCREENSHOT_PAGE), page);
for (const font of fonts) {
  const file = join(fontDirectory, basename(font.fileName));
  if (existsSync(file)) continue;
  const part = `${file}.${String(process.pid)}.part`;
  writeFileSync(part, font.source);
  renameSync(part, file);
}
