#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { PLATFORM_SOURCE } from "./lib/source-roots.mjs";

const root = resolve(import.meta.dirname, "..");
const SINKS = "foundation/authority/policy/information-flow/sinks.ts";

const EFFECTS_WITH_A_NAMED_CALLER = new Set([
  "foundation/authority/access-control/decision-explanation.ts",
  "foundation/control/worker/routes/access-control-explain.ts",
  "workers/platform/src/actors/agent-session.ts",
  "areas/inbox/server/agent-tools/channels/handlers.ts",
  "foundation/tool-handlers/agent-tools/session-support.ts",
  "foundation/tool-handlers/agent-tools/operation-flow.ts",
]);

const CONVERSATION_DELIVERIES = new Set([
  "foundation/authority/access-control/decision-explanation.ts",
  "foundation/conversation/actors/case-conversation-sink.ts",
  "foundation/conversation/case-context-discovery/metadata.ts",
  "surfaces/portal/server/chat/application.ts",
  "surfaces/portal/server/chat/turn/timeline.ts",
  "foundation/conversation/chat/conversation-disclosure.ts",
  "foundation/conversation/chat/information-flow.ts",
  "foundation/control/worker/routes/access-control-explain.ts",
  "areas/commerce/server/payouts/supplier-payout-access.ts",
  "areas/inbox/contract/server/mail-source-authorization.ts",
  "areas/inbox/server/mail-inbox/chat-source-access.ts",
  "areas/inbox/server/mail-inbox/supplier-context.ts",
  "areas/inbox/server/whatsapp/read-authorization.ts",
  "foundation/conversation/projects/context.ts",
  "foundation/conversation/projects/references.ts",
]);

const CLASS_SETS = [
  "INSIDE_CAPABILITIES",
  "OUTSIDE_CAPABILITIES",
  "OTHER_SERVICE_CAPABILITIES",
  "RECIPIENT_CAPABILITIES",
];

const EFFECT_BUILDERS = ["proposalFlowEffect"];

const sinks = readFileSync(resolve(root, SINKS), "utf8");
const classes = CLASS_SETS.map(function classSet(name) {
  const start = new RegExp(`const ${name}\\b[^=]*= new Set\\(\\[`, "u").exec(
    sinks,
  );
  if (start === null)
    throw new Error(`${SINKS}: the class set ${name} is gone`);
  const body = sinks.slice(start.index + start[0].length);
  return body.slice(0, body.indexOf("]);"));
}).join("\n");

const files = execFileSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    ...PLATFORM_SOURCE,
  ],
  { cwd: root, encoding: "utf8" },
)
  .split("\n")
  .filter((path) => path.endsWith(".ts"));

const problems = [];
for (const path of files) {
  if (path === SINKS || path.endsWith("/types.ts")) continue;
  let source;
  try {
    source = readFileSync(resolve(root, path), "utf8");
  } catch {
    continue;
  }
  if (
    source.includes('kind: "conversation_delivery"') &&
    !CONVERSATION_DELIVERIES.has(path)
  )
    problems.push(
      `${path}: a new conversation delivery. If it posts to Slack, go through case-conversation-sink.ts. Then add the file to this script.`,
    );
  const lines = source.split("\n");
  lines.forEach((line, index) => {
    const builds =
      line.includes('kind: "tool_effect"') ||
      EFFECT_BUILDERS.some((builder) => line.includes(`${builder}(`));
    if (!builds || /^\s*(export\s+)?function\s/u.test(line)) return;
    const near = lines.slice(index, index + 8).join("\n");
    const named = /capabilityId:\s*(CAPABILITY_KEYS\.\w+|"[^"]+")/u.exec(
      near,
    )?.[1];
    if (named === undefined) {
      if (!EFFECTS_WITH_A_NAMED_CALLER.has(path))
        problems.push(
          `${path}:${String(index + 1)}: name the capability of this tool effect, so that its class can be checked.`,
        );
      return;
    }
    if (!classes.includes(named))
      problems.push(
        `${path}:${String(index + 1)}: ${named} has no destination class. Add it to a class set in ${SINKS}.`,
      );
  });
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
