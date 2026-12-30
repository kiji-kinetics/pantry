import React from "react";
import type { ReviewCapture } from "@kiji-kinetics/control-api";
import type { CommerceActionRecord } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { ORDER_TEXTS } from "@kiji-kinetics/control-api/texts/orders";
import { refusalMessage } from "@kiji-kinetics/control/portal/control-client";
import type { Language } from "@kiji-kinetics/std/language";

import {
  cancelDialog,
  closeDialogThen,
  DialogHeading,
  syncDialog,
  useHeldWhileClosed,
} from "@kiji-kinetics/ui/dialog";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { Select } from "@kiji-kinetics/ui/select";
import { Button, useMutation } from "@kiji-kinetics/ui/index";
import {
  commerceSelectItems,
  renderCommerceSelectParts,
} from "../commerce/entity-plane/select-items";
import { ORDERS_MESSAGES, type OrdersText } from "./orders-messages";
import {
  proposeCaptureResolution,
  proposeProviderRefundRecord,
  type CaptureResolutionRequest,
  type ProviderRefundRecordRequest,
} from "./requests";

// The two Orders proposals of Plan 98. Each one asks an owner or admin to
// approve it with a step-up sign-in; nothing changes before that.

const RESOLUTIONS = ["refunded", "placed_by_hand"] as const;

/** What staff did for a payment with no order, or a refund with no answer. */
export function CaptureResolutionDialog(
  props: Readonly<{
    organisationId: string;
    /** The payment to resolve; null keeps the dialog closed. */
    capture: ReviewCapture | null;
    onClose: () => void;
    onProposed: (action: CommerceActionRecord) => void;
  }>,
): React.ReactNode {
  const text = useMessages(ORDERS_MESSAGES);
  const items = commerceSelectItems(RESOLUTIONS, text.resolution.choices);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const open = props.capture !== null;
  React.useEffect(syncDialog.bind(null, dialog, open), [open]);
  const { organisationId } = props;
  const send = useMutation(
    (request: CaptureResolutionRequest, idempotencyKey: string) =>
      proposeCaptureResolution(organisationId, request, idempotencyKey),
  );
  const capture = props.capture;
  // The payment stays in view while the dialog fades out.
  const shown = useHeldWhileClosed(capture, open);
  const state = send.state("resolution");
  const isRefund = shown?.reason === "refund_unanswered";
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
      <form
        key={shown?.paymentAttemptId}
        aria-busy={state.kind === "running"}
        onSubmit={submit}
      >
        <DialogHeading
          id="orders-capture-resolution-title"
          title={isRefund ? text.resolution.refundTitle : text.resolution.title}
          close={props.onClose}
        />
        <p>{isRefund ? text.resolution.refundIntro : text.resolution.intro}</p>
        {shown === null ? null : (
          <dl className="access35-dialog-review">
            <div>
              <dt>{isRefund ? text.resolution.refund : text.payment}</dt>
              <dd>
                {formatMoneyMinor(
                  shown.amount.amountMinor,
                  shown.amount.currency,
                )}
              </dd>
            </div>
            <div>
              <dt>{text.review.providerPayment}</dt>
              <dd>
                <bdi>{shown.providerPaymentReference}</bdi>
              </dd>
            </div>
          </dl>
        )}
        {isRefund ? null : (
          <label>
            <span>{text.resolution.whatStaffDid}</span>
            <Select.Root
              name="resolution"
              items={items}
              defaultValue="refunded"
            >
              {renderCommerceSelectParts(items)}
            </Select.Root>
          </label>
        )}
        <label>
          <span>{text.resolution.note}</span>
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
  const text = useMessages(ORDERS_MESSAGES);
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(syncDialog.bind(null, dialog, props.open), [props.open]);
  // The caller removes this dialog when it closes, so a close by the person
  // plays the fade-out first.
  const close = closeDialogThen(dialog, props.onClose);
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
      onCancel={cancelDialog.bind(null, close)}
    >
      <form aria-busy={state.kind === "running"} onSubmit={submit}>
        <DialogHeading
          id="orders-provider-refund-title"
          title={text.recordKomojuRefund}
          close={close}
        />
        <p>{text.providerRefund.intro}</p>
        <label>
          <span>
            {text.providerRefund.amount(
              formatMoneyMinor(props.refundableMinor, props.currency),
            )}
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
          <span>{text.providerRefund.refundId}</span>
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
          <span>{text.reason}</span>
          <input
            name="reason"
            required
            maxLength={256}
            defaultValue={text.providerRefund.defaultReason}
          />
        </label>
        <ProposalFooter state={state} onClose={close} />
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
  const text = useMessages(ORDERS_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const language = useLanguage();
  return (
    <>
      {state.kind === "failed" ? (
        <p className="error-text" role="alert">
          {proposalFailure(text, language, state.error)}
        </p>
      ) : null}
      <div className="access35-dialog-actions">
        <Button onClick={props.onClose}>{common.cancel}</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={state.kind === "running"}
        >
          {state.kind === "running" ? text.sending : text.sendForApproval}
        </Button>
      </div>
    </>
  );
}

/**
 * The words of a refused proposal: the Platform's own sentence, if it gave
 * one, in the person's language (`ORDER_TEXTS`).
 */
function proposalFailure(
  text: OrdersText,
  language: Language,
  error: unknown,
): string {
  const refusal = refusalMessage(error);
  return refusal === null ? text.notSent : ORDER_TEXTS.in(language, refusal);
}
