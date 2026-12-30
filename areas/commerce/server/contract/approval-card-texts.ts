import type {
  ActionLedgerEntry,
  LedgerCanonicalAction,
} from "@kiji-kinetics/authority/actors/action-ledger";
import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  CommerceActionPath,
  CommerceActionRequest,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";

export type CommerceChangeFacts = Readonly<{
  title: string | null;
  fromPriceMinor: number | null;
  allowedRange: Readonly<{ minimumMinor: number; maximumMinor: number }> | null;
}>;

export type CommerceApprovalCardTexts = Readonly<{
  portalUrl(
    env: Env,
    address: Readonly<{ organisationHandle: string; workspaceHandle: string }>,
    nonce: string,
  ): string;
  changeSummary(
    change: CommerceActionRequest | CommerceActionPath,
    facts: CommerceChangeFacts,
  ): string;
  actionSummary(action: Pick<LedgerCanonicalAction, "verb" | "path">): string;
  cardSummary(cardText: string): string;
  waitingCardText(summary: string, slackMayApprove: boolean): string;
  actionCardText(summary: string, entry: ActionLedgerEntry): string;
}>;

export const commerceApprovalCardTexts = definePort<CommerceApprovalCardTexts>(
  "commerce_approval_card_texts",
);
