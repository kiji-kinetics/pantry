import React from "react";
import { toast } from "sonner";
import type { ReviewCapture, ReviewDispute } from "@kiji-kinetics/control-api";

import {
  formatMoneyMinor,
  humanizeIdentifier,
} from "@kiji-kinetics/ui/formatting";
import {
  useLatestRead,
  WorkList,
  WorkRows,
  type WorkListContent,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { readOrdersNeedingReview } from "./requests";
import { CaptureResolutionDialog } from "./order-review-dialogs";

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
  const reader = React.useCallback(
    (signal: AbortSignal) => readOrdersNeedingReview(organisationId, signal),
    [organisationId],
  );
  const { read } = useLatestRead(reader);
  const [resolving, setResolving] = React.useState<ReviewCapture | null>(null);
  const close = React.useCallback(() => setResolving(null), []);
  const proposed = React.useCallback(() => {
    setResolving(null);
    toast.success("Sent for approval. An owner or admin approves it.");
  }, []);
  const captures: WorkListContent =
    read.kind === "ready"
      ? {
          kind: "ready",
          rows: read.value.captures.map((capture) =>
            captureRow(capture, props.canResolve ? setResolving : null),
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
            disputeRow(dispute, props.orderHref),
          ),
        }
      : read.kind === "failed"
        ? { kind: "unavailable" }
        : { kind: "loading" };
  return (
    <div className="orders-review">
      <WorkList
        title="Needs review"
        empty="Nothing needs review. A payment that placed no order, or a buyer's dispute, shows here."
      >
        <WorkRows
          kind="Payment"
          name="The payments with no order"
          content={captures}
        />
        <WorkRows kind="Dispute" name="The disputes" content={disputes} />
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
  capture: ReviewCapture,
  resolve: ((capture: ReviewCapture) => void) | null,
): WorkListRow {
  return {
    id: capture.paymentAttemptId,
    title: captureReason(capture.reason),
    note: `Provider payment ${capture.providerPaymentReference} · ${new Date(capture.openedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}${resolve === null ? " · An owner or admin resolves it" : ""}`,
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
            label: "Resolve",
            run: () => resolve(capture),
            busy: false,
          },
    problem: null,
  };
}

/** Why the payment placed no order, in words. */
function captureReason(reason: string): string {
  return reason === "checkout_expired"
    ? "Paid after the checkout ended"
    : "Paid, but the order was refused";
}

function disputeRow(
  dispute: ReviewDispute,
  orderHref: (orderId: string) => string,
): WorkListRow {
  return {
    id: dispute.disputeId,
    title: `Buyer disputes a payment: ${humanizeIdentifier(dispute.reason).toLowerCase()}`,
    note:
      dispute.state === "action_required" && dispute.responseDueAt !== null
        ? `Evidence due ${new Date(dispute.responseDueAt).toLocaleDateString(undefined, { dateStyle: "medium" })}`
        : "The provider reviews it",
    amount: formatMoneyMinor(
      dispute.amount.amountMinor,
      dispute.amount.currency,
    ),
    quiet: false,
    action: { kind: "open", label: "Open", to: orderHref(dispute.orderId) },
    problem: null,
  };
}
