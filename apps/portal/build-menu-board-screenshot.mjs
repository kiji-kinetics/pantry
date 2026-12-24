#!/usr/bin/env node
// Builds the page of a menu board's screenshot: the board renderer of the
// editor and the TV, with all of its code and styles in one file. The Worker
// writes a draft into the page and gives it to a browser
// (areas/cafe/server/menu-board-screenshot.ts), so the page loads nothing.
// Usage: node build-menu-board-screenshot.mjs <directory>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MENU_BOARD_SCREENSHOT_INPUT,
  MENU_BOARD_SCREENSHOT_PAGE,
} from "@kiji-kinetics/cafe-control-api";
import { build } from "vite";

const portal = dirname(fileURLToPath(import.meta.url));
const source = join(portal, "src/menu-board-screenshot");
const directory = process.argv[2];
if (directory === undefined)
  throw new Error(
    "Name a directory: build-menu-board-screenshot.mjs <directory>",
  );

// A test runner sets another value, and React then gives its development code.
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
      output: { format: "iife" },
    },
  },
});
const code = output.filter((file) => file.type === "chunk");
const styles = output.filter((file) => file.fileName.endsWith(".css"));
if (code.length !== 1 || styles.length !== 1 || output.length !== 2)
  throw new Error(
    `The page needs one script and one style sheet, not ${output.map((file) => file.fileName).join(", ")}`,
  );

const page = readFileSync(join(source, "page.html"), "utf8")
  .replace("%INPUT%", MENU_BOARD_SCREENSHOT_INPUT)
  .replace("<style></style>", () => `<style>${styles[0].source}</style>`)
  .replace(
    "<script></script>",
    // No text of the code may end the element.
    () =>
      `<script>${code[0].code.replaceAll("</script", "<\\/script")}</script>`,
  );
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, MENU_BOARD_SCREENSHOT_PAGE), page);
