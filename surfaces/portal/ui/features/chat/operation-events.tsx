import type { Variant } from "@kiji-kinetics/type-utils";
import React from "react";
import type {
  ChatApproval,
  ChatReceiptReference,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { Clock, ShieldCheck } from "lucide-react";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  type TraceStatus,
} from "@kiji-kinetics/ui/trace";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import "@kiji-kinetics/ui/operations-trace.css";

type ApprovalOutcome = Variant<ChatApproval, "settled">["outcome"];

const OPERATION_MESSAGES = defineMessages({
  en: {
    actionApproval: "Action approval",
    approval: "Approval",
    expires: (time: React.ReactNode): React.ReactNode => <>Expires {time}.</>,
    decisionRecorded: (time: React.ReactNode): React.ReactNode => (
      <>Decision recorded {time}.</>
    ),
    inheritedApproval:
      "Historical approval from the source chat. New actions need their own approval.",
    reviewInIntegration:
      "Review the current action in its integration review. This entry records the approval event.",
    actionReceipt: "Action receipt",
    receipt: "Receipt",
    outcomeUnknownDetail:
      "The recorded outcome is unknown. Reconcile this action before another attempt.",
    approvalRequested: "Approval requested",
    outcome: {
      allowed_once: "Approved once",
      always_allowed: "Always allowed",
      denied: "Declined",
      expired: "Expired",
      failed: "Failed",
    } satisfies Record<ApprovalOutcome, string>,
    receiptState: {
      pending: "Pending",
      succeeded: "Recorded",
      failed: "Action failed",
      reconciliation_required: "Outcome unknown",
    } satisfies Record<ChatReceiptReference["state"], string>,
  },
  ja: {
    actionApproval: "操作の承認",
    approval: "承認",
    expires: (time) => <>{time}に期限切れになります。</>,
    decisionRecorded: (time) => <>{time}に判断を記録しました。</>,
    inheritedApproval:
      "元のチャットでの過去の承認です。新しい操作には、それぞれ承認が必要です。",
    reviewInIntegration:
      "現在の操作は、その連携の確認画面で確認してください。この項目は承認の記録です。",
    actionReceipt: "操作の受領記録",
    receipt: "受領記録",
    outcomeUnknownDetail:
      "記録された結果が不明です。もう一度試す前に、この操作の結果を照合してください。",
    approvalRequested: "承認を依頼中",
    outcome: {
      allowed_once: "今回のみ承認",
      always_allowed: "常に許可",
      denied: "却下",
      expired: "期限切れ",
      failed: "失敗",
    },
    receiptState: {
      pending: "保留中",
      succeeded: "記録済み",
      failed: "操作に失敗しました",
      reconciliation_required: "結果が不明",
    },
  },
});

/** An approval that waits for a decision, shown open in the chat. */
export function ChatApprovalTrace(props: {
  readonly approval: ChatApproval;
  readonly inherited: boolean;
}): React.ReactNode {
  const text = useMessages(OPERATION_MESSAGES);
  return (
    <Trace className="operations-trace" aria-label={text.actionApproval}>
      <ChatApprovalRow {...props} />
    </Trace>
  );
}

/** One approval as a row that opens to its facts. */
export function ChatApprovalRow({
  approval,
  inherited,
}: {
  readonly approval: ChatApproval;
  readonly inherited: boolean;
}): React.ReactNode {
  const text = useMessages(OPERATION_MESSAGES);
  return (
    <TraceCollapsible defaultOpen={approval.kind === "requested"}>
      <TraceCollapsibleTrigger>
        <TraceLine status={approvalStatus(approval)}>
          <TraceIcon>
            <Clock />
          </TraceIcon>
          <TraceTitle>
            {approval.kind === "requested" ? approval.operation : text.approval}
          </TraceTitle>
          <TraceDescription>
            {approval.kind === "requested"
              ? text.approvalRequested
              : text.outcome[approval.outcome]}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        {approval.kind === "requested" ? (
          <>
            <p>
              {approval.effect} · {approval.destination}
            </p>
            <dl className="operations-trace-facts">
              {Object.entries(approval.fields).map(renderField)}
            </dl>
            <p>
              {text.expires(
                <time dateTime={new Date(approval.expiresAt).toISOString()}>
                  {new Date(approval.expiresAt).toLocaleString(portalLocale())}
                </time>,
              )}
            </p>
          </>
        ) : (
          <p>
            {text.decisionRecorded(
              <time dateTime={new Date(approval.settledAt).toISOString()}>
                {new Date(approval.settledAt).toLocaleString(portalLocale())}
              </time>,
            )}
          </p>
        )}
        <p>{inherited ? text.inheritedApproval : text.reviewInIntegration}</p>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** A receipt whose outcome needs attention, shown open in the chat. */
export function ChatReceiptTrace(props: {
  readonly receipt: ChatReceiptReference;
}): React.ReactNode {
  const text = useMessages(OPERATION_MESSAGES);
  return (
    <Trace className="operations-trace" aria-label={text.actionReceipt}>
      <ChatReceiptRow {...props} />
    </Trace>
  );
}

/**
 * One receipt as a row that opens to its summary. A failed or unknown outcome
 * opens at once and shows the receipt, to reconcile the action.
 */
export function ChatReceiptRow({
  receipt,
}: {
  readonly receipt: ChatReceiptReference;
}): React.ReactNode {
  const text = useMessages(OPERATION_MESSAGES);
  const attention = receiptNeedsAttention(receipt);
  return (
    <TraceCollapsible defaultOpen={attention}>
      <TraceCollapsibleTrigger>
        <TraceLine status={receiptStatus(receipt.state)}>
          <TraceIcon>
            <ShieldCheck />
          </TraceIcon>
          <TraceTitle>{text.receipt}</TraceTitle>
          <TraceDescription>
            {text.receiptState[receipt.state]}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <p>{receipt.summary}</p>
        {attention ? (
          <dl className="operations-trace-facts">
            <dt>{text.receipt}</dt>
            <dd>{receipt.receiptId}</dd>
          </dl>
        ) : null}
        {receipt.state === "reconciliation_required" && (
          <p>{text.outcomeUnknownDetail}</p>
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** A failed or unknown outcome stays in view until someone deals with it. */
export function receiptNeedsAttention(receipt: ChatReceiptReference): boolean {
  return (
    receipt.state === "failed" || receipt.state === "reconciliation_required"
  );
}
function renderField(entry: readonly [string, string]): React.ReactNode {
  return (
    <React.Fragment key={entry[0]}>
      <dt>{entry[0]}</dt>
      <dd>{entry[1]}</dd>
    </React.Fragment>
  );
}
function approvalStatus(approval: ChatApproval): TraceStatus {
  if (approval.kind === "requested") return "pending";
  switch (approval.outcome) {
    case "allowed_once":
    case "always_allowed":
      return "completed";
    case "denied":
    case "expired":
      return "pending";
    case "failed":
      return "error";
    default:
      return assertNever(approval.outcome);
  }
}
function receiptStatus(state: ChatReceiptReference["state"]): TraceStatus {
  switch (state) {
    case "pending":
    case "reconciliation_required":
      return "pending";
    case "succeeded":
      return "completed";
    case "failed":
      return "error";
    default:
      return assertNever(state);
  }
}
