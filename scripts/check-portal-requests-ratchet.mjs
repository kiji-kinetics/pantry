#!/usr/bin/env node
import { runCountRatchet } from "./lib/count-ratchet.mjs";
import { inFolders, PORTAL_SOURCE } from "./lib/source-roots.mjs";

const SOURCE = /\.(ts|tsx)$/;
const EXCLUDED = [
  /^apps\/portal\/src\/dev\//,
  /\.test\.[a-z]+$/,
  /^(apps\/portal\/src|foundation\/control\/portal)\/control-client\.ts$/,
];
const IMPORTS_REACT = /from\s+["']react["']/u;
const CALL =
  /(?<![\w.$])control(?:Read|ReadIfChanged|Mutation|Write|SecretMutation|Upload)\s*\(/gu;

runCountRatchet({
  name: "portal requests ratchet",
  script: "scripts/check-portal-requests-ratchet.mjs",
  baseline: "scripts/portal-requests-ratchet.json",
  count: (file, read) =>
    inFolders(file, PORTAL_SOURCE) &&
    SOURCE.test(file) &&
    !EXCLUDED.some((pattern) => pattern.test(file)) &&
    (file.endsWith(".tsx") || IMPORTS_REACT.test(read()))
      ? (read().match(CALL)?.length ?? 0)
      : 0,
  refusal: (file, calls, allowed) =>
    `${file} has ${calls} direct control requests, ${allowed} allowed. Put the request in the request module of the feature, then read it with useLatestRead or change it with useMutation (foundation/ui/README.md).`,
});
