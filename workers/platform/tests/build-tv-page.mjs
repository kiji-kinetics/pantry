#!/usr/bin/env node
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildSingleFilePage,
  writeSingleFilePage,
} from "../../../apps/portal/single-file-page.mjs";

const portal = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../apps/portal",
);
const directory = process.argv[2];
if (directory === undefined)
  throw new Error("Name a directory: build-tv-page.mjs <directory>");

writeSingleFilePage({
  directory,
  file: "tv.html",
  fontDirectory: process.argv[3],
  built: await buildSingleFilePage({
    entry: join(portal, "src/tv/main.tsx"),
    html: '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Kiji screen</title><style></style></head><body><main id="root"></main><script></script></body></html>',
  }),
});
