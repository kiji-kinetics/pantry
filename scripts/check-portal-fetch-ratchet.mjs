#!/usr/bin/env node
import { runCountRatchet } from "./lib/count-ratchet.mjs";
import { inFolders, PORTAL_SOURCE } from "./lib/source-roots.mjs";

const SOURCE = /\.(ts|tsx|mjs|js|jsx)$/;
const EXCLUDED = [
  /^apps\/portal\/src\/dev\//,
  /\.test\.[a-z]+$/,
  /^(apps\/portal\/src|foundation\/control\/portal)\/control-client\.ts$/,
];
const NOT_CONTROL = new Set([
  "surfaces/portal/ui/google-drive/google-drive-picker.ts",
  "areas/kitchen/ui/features/production-run/execution-client.ts",
  "areas/kitchen/ui/features/production-run/execution-worker.ts",
  "areas/kitchen/ui/features/production-run/retained-appliance-worker.ts",
  "surfaces/voice/ui/features/voice/model-cache.ts",
  "areas/kitchen/ui/features/workflow-simulator/rehearsal-examples.ts",
  "areas/kitchen/ui/features/scene/asset-loader.ts",
  "surfaces/voice/ui/features/voice/transport.ts",
  "surfaces/portal/ui/main.tsx",
  "surfaces/portal/ui/tv/player.tsx",
  "surfaces/portal/ui/stale-release.ts",
  "areas/kitchen/ui/features/workflow-simulator/duke-layout-preview.ts",
]);
const CALL = /(?<![\w.$])fetch\s*\(/gu;

runCountRatchet({
  name: "portal fetch ratchet",
  script: "scripts/check-portal-fetch-ratchet.mjs",
  baseline: "scripts/portal-fetch-ratchet.json",
  count: (file, read) =>
    inFolders(file, PORTAL_SOURCE) &&
    SOURCE.test(file) &&
    !EXCLUDED.some((pattern) => pattern.test(file)) &&
    !NOT_CONTROL.has(file)
      ? (read().match(CALL)?.length ?? 0)
      : 0,
  refusal: (file, calls, allowed) =>
    `${file} has ${calls} raw fetch calls, ${allowed} allowed. Read the control API with controlRead and change it with controlMutation (foundation/control/portal/control-client.ts).`,
});
