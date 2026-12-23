#!/usr/bin/env node
// Fails when a change of the product is added beside the gate (FND-12).
//
// A feature is an operation, and the page is one of its callers. An operation
// runs from the page, the agent, a script, a schedule and a spoken command
// with the same checks and one activity line. A change that only a control
// route holds has one caller: the page. This count finds both ends of such a
// change:
//
//   - in the Portal, each call that changes something through the control
//     client and not through `requestOperation`;
//   - in the Worker, each `authorizeOrganisationRequest` that can admit a
//     change, which is each one whose `mutation` is not `false`.
//
// The baseline in scripts/operations-ratchet.json lists the changes that were
// there before the gate. A listed file may not add one, and a new file may
// have none. When a change becomes an operation, lower its entry with
// --update.
//
//   node scripts/check-operations-ratchet.mjs            check
//   node scripts/check-operations-ratchet.mjs --update   lower entries, drop files with no call
//   node scripts/check-operations-ratchet.mjs --init     write the baseline from the current tree
import { runCountRatchet } from "./lib/count-ratchet.mjs";
import {
  inFolders,
  PLATFORM_SOURCE,
  PORTAL_SOURCE,
} from "./lib/source-roots.mjs";

const SOURCE = /\.(ts|tsx)$/;
const TEST = /\.test\.[a-z]+$/;
// The gate, the route of the reads and the two clients that every caller
// shares. A read sends its input by POST and changes nothing.
const THE_GATE = new Set([
  "foundation/control/portal/control-client.ts",
  "foundation/control/portal/operation-client.ts",
  "foundation/operations/page.ts",
  "foundation/operations/read-page.ts",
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

/** The calls that can admit a change: the fifth argument is not `false`. */
function routeChanges(source) {
  let changes = 0;
  for (const call of source.matchAll(ROUTE))
    if (argumentsAt(source, call.index + call[0].length)[4] !== "false")
      changes += 1;
  return changes;
}

/** The arguments of a call as text, from the place after its bracket. */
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
