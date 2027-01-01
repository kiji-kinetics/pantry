import { describe, expect, it } from "vitest";

import type { OperatorDraftCommand } from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import {
  presentConfigurationCommand,
  previewCode,
  renderConfigurationPreview,
  replyAcceptsDraft,
  replyCancelsDraft,
} from "@kiji-kinetics/surface-slack/server/configuration-presentation";
import type { OperatorConfigurationDraft } from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import { receiptLimitCommand } from "./receipt-limit-draft";
import { requireOrganisationId } from "./test-ids";

const ORGANISATION = requireOrganisationId("organisation_parity");
const PRICE_ALLOWANCE: OperatorDraftCommand = {
  family: "offer_price_allowance",
  allowance: {
    kind: "set_offer_price_allowance",
    offerId: "commerce:merchant_cafe:offer_coffee",
    expectedRevision: null,
    maxMovementBps: 500,
  },
};

describe("configuration surface parity", () => {
  it("accepts only a reply naming this change's action and its own code", () => {
    const draft = pendingDraft(receiptLimitCommand(5_000));
    const code = previewCode(draft.commandDigest);
    expect(replyAcceptsDraft(`Change the limit ${code}`, draft)).toBe(true);
    expect(
      replyAcceptsDraft(`  change the limit ${code.toLowerCase()}! `, draft),
    ).toBe(true);
    expect(replyAcceptsDraft("yes", draft)).toBe(false);
    expect(replyAcceptsDraft("ok do it", draft)).toBe(false);
    expect(replyAcceptsDraft("Change the limit", draft)).toBe(false);
    expect(replyAcceptsDraft("Change the limit ABC123", draft)).toBe(false);
    expect(replyAcceptsDraft(`Save price allowance ${code}`, draft)).toBe(
      false,
    );
    expect(replyCancelsDraft("Cancel")).toBe(true);
    expect(replyCancelsDraft(`Change the limit ${code}`)).toBe(false);
  });

  it("gives two changes of the same shape different codes", () => {
    const limit = pendingDraft(receiptLimitCommand(5_000));
    const other = {
      ...pendingDraft(receiptLimitCommand(8_000)),
      commandDigest: "c".repeat(64),
    };
    expect(previewCode(limit.commandDigest)).not.toBe(
      previewCode(other.commandDigest),
    );
    expect(
      replyAcceptsDraft(
        `${presentConfigurationCommand(other.command).actionLabel} ${previewCode(other.commandDigest)}`,
        limit,
      ),
    ).toBe(false);
  });

  it("puts the action words an operator must reply with into the preview", () => {
    for (const command of [receiptLimitCommand(5_000), PRICE_ALLOWANCE]) {
      const draft = pendingDraft(command);
      const preview = renderConfigurationPreview(draft);
      if (preview.kind !== "preview") throw new Error("expected a preview");
      expect(preview.text).toContain(preview.actionLabel);
      expect(preview.text).toContain("Cancel");
      expect(replyAcceptsDraft(preview.actionLabel, draft)).toBe(true);
    }
  });
});

function pendingDraft(
  command: OperatorDraftCommand,
): OperatorConfigurationDraft {
  return {
    draftId: "draft_1",
    organisationId: ORGANISATION,
    caseId: "case_1",
    actorUserId: "user_fbe449f6-7995-538c-a3a8-81b0623a641e",
    actorPersonId: "person_owner",
    command,
    commandDigest: "a".repeat(64),
    mutationId: "mutation_1",
    state: "pending",
    createdAt: 1_000,
    expiresAt: 100_000,
    decidedAt: null,
    receiptCode: null,
  };
}
