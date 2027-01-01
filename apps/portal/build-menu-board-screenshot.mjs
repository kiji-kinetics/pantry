#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MENU_BOARD_SCREENSHOT_INPUT,
  MENU_BOARD_SCREENSHOT_PAGE,
} from "@kiji-kinetics/cafe-control-api";

import {
  buildSingleFilePage,
  writeSingleFilePage,
} from "./single-file-page.mjs";

const portal = dirname(fileURLToPath(import.meta.url));
const source = join(portal, "src/menu-board-screenshot");
const directory = process.argv[2];
if (directory === undefined)
  throw new Error(
    "Name a directory: build-menu-board-screenshot.mjs <directory>",
  );

writeSingleFilePage({
  directory,
  file: MENU_BOARD_SCREENSHOT_PAGE,
  fontDirectory: process.argv[3],
  built: await buildSingleFilePage({
    entry: join(source, "main.tsx"),
    html: readFileSync(join(source, "page.html"), "utf8").replace(
      "%INPUT%",
      MENU_BOARD_SCREENSHOT_INPUT,
    ),
  }),
});
