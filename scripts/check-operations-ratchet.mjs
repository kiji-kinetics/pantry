#!/usr/bin/env node
import { runCountRatchet } from "./lib/count-ratchet.mjs";
import {
  inFolders,
  PLATFORM_SOURCE,
  PORTAL_SOURCE,
} from "./lib/source-roots.mjs";

const SOURCE = /\.(ts|tsx)$/;
const TEST = /\.test\.[a-z]+$/;
const THE_GATE = new Set([
  "foundation/control/portal/control-client.ts",
  "foundation/control/portal/operation-client.ts",
  "foundation/control/portal/passkeys.ts",
  "foundation/control/portal/strong-sign-in.ts",
  "foundation/control/worker/routes/passkeys.ts",
  "foundation/operations/page.ts",
  "foundation/operations/read-page.ts",
  "surfaces/voice/server/turn.ts",
  "surfaces/voice/ui/features/voice/turn-request.ts",
]);
const PAGE_CHANGE =
  /(?<![\w.$])(?<!function )control(?:Mutation|Write|Upload|SecretMutation|Send)\s*(?:<[^()]*>)?\(/gu;
const ROUTE = /(?<!function )(?<![\w.$])authorizeOrganisationRequest\(/gu;

runCountRatchet({
  name: "operations ratchet",
  script: "scripts/check-operations-ratchet.mjs",
  baseline: "scripts/operations-ratchet.json",
  count: (file, read) => {
    if (!SOURCE.test(file) || TEST.test(file) || THE_GATE.has(file)) return 0;
    if (inFolders(file, PORTAL_SOURCE))
      return read().match(PAGE_CHANGE)?.length ?? 0;
    return inFolders(file, PLATFORM_SOURCE) ? routeChanges(read()) : 0;
  },
  refusal: (file, changes, allowed) =>
    `${file} has ${changes} changes beside the gate, ${allowed} allowed. A feature is an operation: define it in areas/<area>/server/operations/ and call it with requestOperation (docs/specs/foundation/12-operations.md).`,
});

function routeChanges(source) {
  let changes = 0;
  for (const call of source.matchAll(ROUTE))
    if (argumentsAt(source, call.index + call[0].length)[4] !== "false")
      changes += 1;
  return changes;
}

function argumentsAt(source, start) {
  const found = [];
  let depth = 0;
  let from = start;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if ("([{".includes(char)) depth += 1;
    else if (")]}".includes(char)) {
      if (depth === 0) {
        found.push(source.slice(from, index).trim());
        return found;
      }
      depth -= 1;
    } else if (char === "," && depth === 0) {
      found.push(source.slice(from, index).trim());
      from = index + 1;
    }
  }
  return found;
}
