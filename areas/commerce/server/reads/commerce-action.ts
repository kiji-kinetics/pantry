import { findActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { isCommerceLedgerAction } from "@kiji-kinetics/authority/actors/action-ledger";
import { isCommerceActionNonce } from "@kiji-kinetics/authority/approval-authentication";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import type { OrganisationCommerceRpc } from "../actors/organisation/organisation-commerce";
import { commerceApprovalCardTexts } from "../contract/approval-card-texts";

type ActionActor = PlacedActorRpc & Pick<OrganisationCommerceRpc, "peekAction">;

const SETTLED = new Set(["confirmed", "failed", "rejected", "expired"]);

export const commerceActionRead = defineRead({
  id: "commerce_action.read",
  title: { en: "One commerce change", ja: "販売の変更の状況" },
  description:
    "Read what became of one commerce change that needs an approval, such as a price, a refund, a menu or a stock change. Give the actionId: the id of the proposal, or an id of the kind action_approval of needs_me_read. It reads no step of an operation: for a step that waited on a card (an id that starts with dec_ or act_), call activity_read with that id. proposed and approval_requested wait for an owner or admin until expiresAt; signed and executing are approved and run now; confirmed is done; failed changed nothing or was refused by the provider; indeterminate means that nobody knows yet if it happened, so do not propose it again; rejected and expired did not happen.",
  words: {
    en: "was it approved, did the refund go through, did the price change happen, status of my proposal, is the approval still waiting, what happened to the change, was it rejected",
    ja: "承認されましたか、返金は完了しましたか、価格は変わりましたか、提案の状況、承認待ち、却下、期限切れ、変更はどうなりましたか",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({ actionId: RECORD_ID }, { additionalProperties: false }),
  subject: ({ actionId }) => ({ type: "commerce_action", id: actionId }),
  view: Type.Object({
    actionId: RECORD_ID,
    summary: writtenText("member", 400),
    operation: CODE_WORD,
    state: oneOf([
      "proposed",
      "approval_requested",
      "signed",
      "executing",
      "indeterminate",
      "confirmed",
      "failed",
      "rejected",
      "expired",
    ]),
    amount: orNull(
      Type.Object({ amountMinor: Type.Integer(), currency: CODE_WORD }),
    ),
    caseId: RECORD_ID,
    proposedAt: ISO_TIME,
    updatedAt: ISO_TIME,
    expiresAt: orNull(ISO_TIME),
    settled: Type.Boolean(),
  }),
  run: async ({ env, scope, now }: ReadContext<Env>, { actionId }) => {
    // A step of an operation has its line in the activity, not an action here.
    if (/^(?:dec|act)_/u.test(actionId))
      return {
        kind: "invalid",
        detail:
          "This is the id of a step of an operation, not of a commerce proposal. Call activity_read with this id: it gives the state of the step today",
      };
    if (!isCommerceActionNonce(actionId)) return { kind: "missing" };
    const organisation = await findActiveOrganisationActorAtScope<ActionActor>({
      scope,
      namespace: env.ORGANISATION,
    });
    if (organisation === null) return { kind: "missing" };
    const read = await organisation.peekAction({
      organisationId: scope.organisationId,
      nonce: actionId,
      now,
    });
    if (!read.ok)
      return {
        kind:
          read.error.code === "action_not_found" ? "missing" : "unavailable",
      };
    const entry = read.value;
    const { action } = entry;
    if (
      action.authority.kind === "custom_connector" ||
      !isCommerceLedgerAction(action)
    )
      return { kind: "missing" };
    return {
      kind: "found",
      view: {
        actionId,
        summary: commerceApprovalCardTexts.use().actionSummary(action),
        operation: action.verb,
        state: entry.state,
        amount:
          action.amount === null
            ? null
            : {
                amountMinor: minorOf(action.amount),
                currency: action.amount.currency,
              },
        caseId: entry.caseId,
        proposedAt: isoTime(entry.createdAt),
        updatedAt: isoTime(entry.updatedAt),
        expiresAt:
          entry.state === "proposed" || entry.state === "approval_requested"
            ? isoTime(action.exp)
            : null,
        settled: SETTLED.has(entry.state),
      },
    };
  },
});

function minorOf({
  value,
  currency,
}: Readonly<{ value: number; currency: string }>): number {
  const digits =
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 0;
  return Math.round(value * 10 ** digits);
}
