import React from "react";
import { toast } from "sonner";
import type { ReviewCapture, ReviewDispute } from "@kiji-kinetics/control-api";

import {
  formatMoneyMinor,
  humanizeIdentifier,
} from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  useLatestRead,
  WorkList,
  WorkRows,
  type WorkListContent,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { readOrdersNeedingReview } from "./requests";
import { CaptureResolutionDialog } from "./order-review-dialogs";
import { ORDERS_MESSAGES, type OrdersText } from "./orders-messages";

// Orders › Needs review (Plan 98): payments that the provider took and that
// placed no order, and the open disputes of buyers. Staff who work the orders
// see the list; an owner or admin sends a resolution for approval.

export function NeedsReview(
  props: Readonly<{
    organisationId: string;
    /** An owner or admin may send a resolution for approval. */
    canResolve: boolean;
    orderHref: (orderId: string) => string;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(ORDERS_MESSAGES);
  const reader = React.useCallback(
    (signal: AbortSignal) => readOrdersNeedingReview(organisationId, signal),
    [organisationId],
  );
  const { read } = useLatestRead(reader);
  const [resolving, setResolving] = React.useState<ReviewCapture | null>(null);
  const close = React.useCallback(() => setResolving(null), []);
  const sent = text.sentForApproval;
  const proposed = React.useCallback(() => {
    setResolving(null);
    toast.success(sent);
  }, [sent]);
  const captures: WorkListContent =
    read.kind === "ready"
      ? {
          kind: "ready",
          rows: read.value.captures.map((capture) =>
            captureRow(text, capture, props.canResolve ? setResolving : null),
          ),
        }
      : read.kind === "failed"
        ? { kind: "unavailable" }
        : { kind: "loading" };
  const disputes: WorkListContent =
    read.kind === "ready"
      ? {
          kind: "ready",
          rows: read.value.disputes.map((dispute) =>
            disputeRow(text, dispute, props.orderHref),
          ),
        }
      : read.kind === "failed"
        ? { kind: "unavailable" }
        : { kind: "loading" };
  return (
    <div className="orders-review">
      <WorkList title={text.views.review} empty={text.review.empty}>
        <WorkRows
          kind={text.review.paymentKind}
          name={text.review.payments}
          content={captures}
        />
        <WorkRows
          kind={text.review.disputeKind}
          name={text.review.disputes}
          content={disputes}
        />
      </WorkList>
      <CaptureResolutionDialog
        organisationId={organisationId}
        capture={resolving}
        onClose={close}
        onProposed={proposed}
      />
    </div>
  );
}

function captureRow(
  text: OrdersText,
  capture: ReviewCapture,
  resolve: ((capture: ReviewCapture) => void) | null,
): WorkListRow {
  const words = text.review;
  return {
    id: capture.paymentAttemptId,
    title: captureReason(text, capture.reason),
    note: `${words.providerPayment} ${capture.providerPaymentReference} · ${new Date(capture.openedAt).toLocaleString(portalLocale(), { dateStyle: "medium", timeStyle: "short" })}${resolve === null ? ` · ${words.ownerResolves}` : ""}`,
    amount: formatMoneyMinor(
      capture.amount.amountMinor,
      capture.amount.currency,
    ),
    quiet: false,
    action:
      resolve === null
        ? null
        : {
            kind: "write",
            label: words.resolve,
            run: () => resolve(capture),
            busy: false,
          },
    problem: null,
  };
}

/** Why the payment needs a person, in words. */
function captureReason(text: OrdersText, reason: string): string {
  switch (reason) {
    case "checkout_expired":
      return text.review.paidAfterCheckout;
    case "refund_unanswered":
      return text.review.refundWithNoAnswer;
    default:
      return text.review.paidButRefused;
  }
}

function disputeRow(
  text: OrdersText,
  dispute: ReviewDispute,
  orderHref: (orderId: string) => string,
): WorkListRow {
  const words = text.review;
  return {
    id: dispute.disputeId,
    title: words.dispute(humanizeIdentifier(dispute.reason).toLowerCase()),
    note:
      dispute.state === "action_required" && dispute.responseDueAt !== null
        ? words.evidenceDue(
            new Date(dispute.responseDueAt).toLocaleDateString(portalLocale(), {
              dateStyle: "medium",
            }),
          )
        : words.providerReviews,
    amount: formatMoneyMinor(
      dispute.amount.amountMinor,
      dispute.amount.currency,
    ),
    quiet: false,
    action: { kind: "open", label: text.open, to: orderHref(dispute.orderId) },
    problem: null,
  };
}
