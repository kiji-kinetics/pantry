import type { DraftAgentReadArgs } from "../../actors/product-description-draft";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineCommerceTool } from "./services";

const PRODUCT_ID_PATTERN = /^[A-Za-z0-9_:-]{1,256}$/;

export const productDescriptionDraftRead = defineCommerceTool({
  name: "product_description_draft_read",
  description:
    "Read the current Product projection and its description draft for one exact product. " +
    "The result includes the product id, the source revision and the text of the draft. product_description_draft_edit changes the draft. " +
    "In a Slack thread that an owner connected to a draft, pass productId null to read that draft.",
  input: jsonSchema({
    type: "object",
    properties: {
      productId: {
        type: ["string", "null"],
        pattern: "^[A-Za-z0-9_:-]{1,256}$",
        description:
          "The shop's plain product id, or null for the draft connected to this Slack thread.",
      },
    },
    required: ["productId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseProductDescriptionDraftReadArgs([input]),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "product description draft read is unavailable",
  handler: ({ readProductDescriptionDraft }) =>
    readProductDescriptionDraft === undefined ? undefined : (request) => readProductDescriptionDraft(request),
});

function parseProductDescriptionDraftReadArgs(
  args: readonly unknown[],
): DraftAgentReadArgs {
  if (
    args.length !== 1 ||
    !isRecord(args[0]) ||
    !hasExactKeys(args[0], ["productId"]) ||
    (args[0].productId !== null &&
      (typeof args[0].productId !== "string" ||
        !PRODUCT_ID_PATTERN.test(args[0].productId)))
  ) {
    throw new TypeError("product_description_draft_read arguments are invalid");
  }
  return { productId: args[0].productId };
}
