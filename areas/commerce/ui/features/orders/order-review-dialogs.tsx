import React from "react";
import type { ReviewCapture } from "@kiji-kinetics/control-api";
import type { CommerceActionRecord } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";

import {
  cancelDialog,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Select } from "@kiji-kinetics/ui/select";
import { Button, useMutation } from "@kiji-kinetics/ui/index";
import {
  proposeCaptureResolution,
  proposeProviderRefundRecord,
  type CaptureResolutionRequest,
  type ProviderRefundRecordRequest,
} from "./requests";

// The two Orders proposals of Plan 98. Each one asks an owner or admin to
// approve it with a step-up sign-in; nothing changes before that.

const RESOLUTIONS = [
  { value: "refunded", label: "Refunded in the provider's dashboard" },
  { value: "placed_by_hand", label: "Order made by hand" },
] as const;

/** What staff did for a payment that placed no order. */
export function CaptureResolutionDialog(
  props: Readonly<{
    organisationId: string;
    /** The payment to resolve; null keeps the dialog closed. */
    capture: ReviewCapture | null;
    onClose: () => void;
    onProposed: (action: CommerceActionRecord) => void;
  }>,
): React.ReactNode {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const open = props.capture !== null;
  React.useEffect(syncDialog.bind(null, dialog, open), [open]);
  const { organisationId } = props;
  const send = useMutation(
    (request: CaptureResolutionRequest, idempotencyKey: string) =>
      proposeCaptureResolution(organisationId, request, idempotencyKey),
  );
  const capture = props.capture;
  const state = send.state("resolution");
  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (capture === null) return;
    const form = new FormData(event.currentTarget);
    const note = String(form.get("note") ?? "").trim();
    void send
      .run("resolution", {
        paymentAttemptId: capture.paymentAttemptId,
        expectedRevision: capture.revision,
        resolution:
          form.get("resolution") === "placed_by_hand"
            ? "placed_by_hand"
            : "refunded",
        note: note.length === 0 ? null : note,
      })
      .then((outcome) => {
        if (outcome.kind === "done") props.onProposed(outcome.value);
      });
  };
  return (
    <dialog
      className="access35-dialog"
      ref={dialog}
      aria-labelledby="orders-capture-resolution-title"
      onCancel={cancelDialog.bind(null, props.onClose)}
    >
      <form aria-busy={state.kind === "running"} onSubmit={submit}>
        <DialogHeading
          id="orders-capture-resolution-title"
          title="Resolve a payment with no order"
          close={props.onClose}
        />
        <p>
          Refund the buyer or make the order in the provider's dashboard or on
          the Register first. Then record what you did. An owner or admin
          approves the record.
        </p>
        {capture === null ? null : (
          <dl className="access35-dialog-review">
            <div>
              <dt>Payment</dt>
              <dd>
                {formatMoneyMinor(
                  capture.amount.amountMinor,
                  capture.amount.currency,
                )}
              </dd>
            </div>
            <div>
              <dt>Provider payment</dt>
              <dd>
                <bdi>{capture.providerPaymentReference}</bdi>
              </dd>
            </div>
          </dl>
        )}
        <label>
          <span>What staff did</span>
          <Select.Root
            name="resolution"
            items={RESOLUTIONS}
            defaultValue="refunded"
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {RESOLUTIONS.map((item) => (
                <Select.Item key={item.value} value={item.value}>
                  {item.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </label>
        <label>
          <span>Note (optional)</span>
          <textarea name="note" maxLength={500} />
        </label>
        <ProposalFooter state={state} onClose={props.onClose} />
      </form>
    </dialog>
  );
}

/** The record of a refund that staff made in KOMOJU's dashboard. */
export function ProviderRefundDialog(
  props: Readonly<{
    organisationId: string;
    open: boolean;
    orderId: string;
    orderRevision: number;
    /** The money that the payment still holds, in minor units. */
    refundableMinor: number;
    currency: string;
    onClose: () => void;
    onProposed: (action: CommerceActionRecord) => void;
  }>,
): React.ReactNode {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(syncDialog.bind(null, dialog, props.open), [props.open]);
  const { organisationId } = props;
  const send = useMutation(
    (request: ProviderRefundRecordRequest, idempotencyKey: string) =>
      proposeProviderRefundRecord(organisationId, request, idempotencyKey),
  );
  const state = send.state("record");
  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void send
      .run("record", {
        orderId: props.orderId,
        expectedOrderRevision: props.orderRevision,
        amountMinor: Number(form.get("amount")),
        providerRefundReference: String(form.get("reference") ?? "").trim(),
        reason: String(form.get("reason") ?? "").trim(),
      })
      .then((outcome) => {
        if (outcome.kind === "done") props.onProposed(outcome.value);
      });
  };
  return (
    <dialog
      className="access35-dialog"
      ref={dialog}
      aria-labelledby="orders-provider-refund-title"
      onCancel={cancelDialog.bind(null, props.onClose)}
    >
      <form aria-busy={state.kind === "running"} onSubmit={submit}>
        <DialogHeading
          id="orders-provider-refund-title"
          title="Record a refund made in KOMOJU"
          close={props.onClose}
        />
        <p>
          KOMOJU refunds a konbini, bank transfer or Pay-easy payment only in
          its own dashboard. Make the refund there first, then record it here.
          No money moves. An owner or admin approves the record.
        </p>
        <label>
          <span>
            Amount refunded (at most{" "}
            {formatMoneyMinor(props.refundableMinor, props.currency)})
          </span>
          <input
            name="amount"
            type="number"
            inputMode="numeric"
            min={1}
            max={props.refundableMinor}
            step={1}
            required
            defaultValue={props.refundableMinor}
          />
        </label>
        <label>
          <span>KOMOJU refund ID</span>
          <input
            name="reference"
            required
            maxLength={128}
            pattern="\S+"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label>
          <span>Reason</span>
          <input
            name="reason"
            required
            maxLength={256}
            defaultValue="Refunded in KOMOJU"
          />
        </label>
        <ProposalFooter state={state} onClose={props.onClose} />
      </form>
    </dialog>
  );
}

/** The refusal of the last send, if any, and the two buttons of a dialog. */
function ProposalFooter(
  props: Readonly<{
    state: ReturnType<ReturnType<typeof useMutation>["state"]>;
    onClose: () => void;
  }>,
): React.ReactNode {
  const { state } = props;
  return (
    <>
      {state.kind === "failed" ? (
        <p className="error-text" role="alert">
          {proposalFailure(state.error)}
        </p>
      ) : null}
      <div className="access35-dialog-actions">
        <Button onClick={props.onClose}>Cancel</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={state.kind === "running"}
        >
          {state.kind === "running" ? "Sending…" : "Send for approval"}
        </Button>
      </div>
    </>
  );
}

/** The words of a refused proposal: the Platform's own sentence, if it gave one. */
function proposalFailure(error: unknown): string {
  const details =
    error instanceof Error && "details" in error ? error.details : null;
  if (
    typeof details === "object" &&
    details !== null &&
    "message" in details &&
    typeof details.message === "string"
  )
    return details.message;
  return "This could not be sent for approval. Read the page again and try again.";
}
