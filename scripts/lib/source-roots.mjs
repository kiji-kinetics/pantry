import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const SOURCE_ROOTS = [
  "apps",
  "areas",
  "foundation",
  "packages",
  "services",
  "surfaces",
  "workers",
];

export const PLATFORM_SOURCE = ["workers/platform/src", "foundation"];
PLATFORM_SOURCE.push("packages/collaboration/worker");
PLATFORM_SOURCE.push("areas/devices/server");
PLATFORM_SOURCE.push("areas/brain/server");
PLATFORM_SOURCE.push("areas/organisation/server");
PLATFORM_SOURCE.push("areas/cafe/server");
PLATFORM_SOURCE.push("areas/inbox/server");
PLATFORM_SOURCE.push("areas/integrations/server");
PLATFORM_SOURCE.push("areas/commerce/server");
PLATFORM_SOURCE.push("areas/kitchen/server");
PLATFORM_SOURCE.push("surfaces/whatsapp/server");
PLATFORM_SOURCE.push("surfaces/email/server");
PLATFORM_SOURCE.push("surfaces/slack/server");
PLATFORM_SOURCE.push("surfaces/webhooks/server");
PLATFORM_SOURCE.push("surfaces/voice/server");
PLATFORM_SOURCE.push("surfaces/outside-apps/server");
PLATFORM_SOURCE.push("surfaces/portal/server");
PLATFORM_SOURCE.push("areas/commerce/contract/server");
PLATFORM_SOURCE.push("areas/inbox/contract/server");
PLATFORM_SOURCE.push("areas/devices/contract/server");
PLATFORM_SOURCE.push("areas/kitchen/contract/server");
PLATFORM_SOURCE.push("areas/brain/contract/server");
PLATFORM_SOURCE.push("areas/cafe/contract/server");
PLATFORM_SOURCE.push("areas/integrations/contract/server");
PLATFORM_SOURCE.push("areas/organisation/contract/server");
PLATFORM_SOURCE.push("areas/billing/server", "areas/billing/contract/server");

export const PORTAL_SOURCE = [
  "apps/portal/src",
  "foundation/control/portal",
  "foundation/ui",
];
PORTAL_SOURCE.push("packages/collaboration/portal");
PORTAL_SOURCE.push("areas/devices/ui");
PORTAL_SOURCE.push("areas/brain/ui");
PORTAL_SOURCE.push("areas/organisation/ui");
PORTAL_SOURCE.push("areas/cafe/ui");
PORTAL_SOURCE.push("areas/inbox/ui");
PORTAL_SOURCE.push("areas/integrations/ui");
PORTAL_SOURCE.push("areas/commerce/ui");
PORTAL_SOURCE.push("areas/kitchen/ui");
PORTAL_SOURCE.push("surfaces/voice/ui");
PORTAL_SOURCE.push("surfaces/outside-apps/ui");
PORTAL_SOURCE.push("surfaces/portal/ui");
PORTAL_SOURCE.push("areas/commerce/contract/ui");
PORTAL_SOURCE.push("areas/inbox/contract/ui");
PORTAL_SOURCE.push("areas/kitchen/contract/ui");
PORTAL_SOURCE.push("areas/brain/contract/ui");
PORTAL_SOURCE.push("areas/integrations/contract/ui");
PORTAL_SOURCE.push("areas/organisation/contract/ui");
PORTAL_SOURCE.push("areas/billing/ui", "areas/billing/contract/ui");

export function inFolders(path, folders) {
  return folders.some((folder) => path.startsWith(`${folder}/`));
}

const SKIPPED = new Set(["node_modules", "dist", ".wrangler", "target"]);

function filesUnder(directory, test) {
  const found = [];
  for (const name of readdirSync(directory)) {
    if (SKIPPED.has(name) || name.startsWith(".")) continue;
    const path = join(directory, name);
    if (statSync(path).isDirectory()) found.push(...filesUnder(path, test));
    else if (test(name)) found.push(path);
  }
  return found;
}

export function filesIn(root, folders, test) {
  return folders.flatMap((folder) => filesUnder(join(root, folder), test));
}
