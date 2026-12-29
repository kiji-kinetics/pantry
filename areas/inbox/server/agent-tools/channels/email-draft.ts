import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineChannelTool } from "./services";

export const emailDraftRead = defineChannelTool({
  name: "email_draft_read",
  description:
    "Read the organisation's saved shared email draft after this Slack thread has been explicitly shared. " +
    "The result includes subject, preview, body, observation time, and the revision required for an edit.",
  input: jsonSchema({
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseEmailDraftReadArgs([input]),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.marketingEmailDraftEdit,
  },
  unavailable: "email draft read is unavailable",
  handler: ({ readEmailDraft }) =>
    readEmailDraft === undefined ? undefined : () => readEmailDraft(),
});

function parseEmailDraftReadArgs(
  args: readonly unknown[],
): Readonly<Record<string, never>> {
  if (args.length !== 1 || !isRecord(args[0]) || !hasExactKeys(args[0], [])) {
    throw new TypeError("email_draft_read arguments are invalid");
  }
  return {};
}
