import React from "react";
import { toast } from "sonner";
import type { OrderPaymentView } from "@kiji-kinetics/control-api";
import type { CommerceActionRecord } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";

import { Button, useLatestRead } from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { readOrderPayments } from "../../orders/requests";
import { ProviderRefundDialog } from "../../orders/order-review-dialogs";
import { ORDERS_MESSAGES, type OrdersText } from "../../orders/orders-messages";
import { paymentMethodName } from "../../payment-accounts/method-names";

/**
 * The payments of a Kiji Checkout order (Plan 98): how the buyer paid, what
 * went back, and the refunds that staff recorded from KOMOJU's dashboard. An
 * owner or admin can record a KOMOJU refund of a konbini, bank transfer or
 * Pay-easy payment; the record waits for an approval.
 */
export function OrderPaymentsSection(
  props: Readonly<{
    organisationId: string;
    /** The order's own id in Commerce. */
    orderId: string;
    canRecord: boolean;
    onActionProposed: ((action: CommerceActionRecord) => void) | undefined;
  }>,
): React.ReactNode {
  const { organisationId, orderId } = props;
  const text = useMessages(ORDERS_MESSAGES);
  const words = text.payments;
  const reader = React.useCallback(
    (signal: AbortSignal) => readOrderPayments(organisationId, orderId, signal),
    [organisationId, orderId],
  );
  const { read } = useLatestRead(reader);
  const [recording, setRecording] = React.useState<OrderPaymentView | null>(
    null,
  );
  if (read.kind !== "ready")
    return read.kind === "failed" ? (
      <section className="commerce-dossier-section" aria-label={text.payment}>
        <h3>{text.payment}</h3>
        <p className="empty-state commerce-empty">{words.notRead}</p>
      </section>
    ) : null;
  const view = read.value;
  if (view.payments.length === 0) return null;
  const close = (): void => setRecording(null);
  const proposed = (action: CommerceActionRecord): void => {
    setRecording(null);
    props.onActionProposed?.(action);
    toast.success(text.sentForApproval);
  };
  return (
    <section
      className="commerce-dossier-section"
      aria-labelledby="commerce-order-payments-title"
    >
      <h3 id="commerce-order-payments-title">{text.payment}</h3>
      <dl className="commerce-facts">
        {view.payments.map((payment) => (
          <React.Fragment key={payment.paymentId}>
            <div>
              <dt>{words.paidWith}</dt>
              <dd>
                {payment.method === null
                  ? words.inPerson
                  : paymentMethodName(payment.method)}
              </dd>
            </div>
            <div>
              <dt>{words.amount}</dt>
              <dd className="commerce-numeric">
                {formatMoneyMinor(
                  payment.amount.amountMinor,
                  payment.amount.currency,
                )}
              </dd>
            </div>
            <div>
              <dt>{words.state}</dt>
              <dd>{paymentStateLabel(text, payment.state)}</dd>
            </div>
            {payment.refundedMinor === 0 ? null : (
              <div>
                <dt>{words.refunded}</dt>
                <dd className="commerce-numeric">
                  {formatMoneyMinor(
                    payment.refundedMinor,
                    payment.amount.currency,
                  )}
                </dd>
              </div>
            )}
          </React.Fragment>
        ))}
        {view.providerRefunds.map((refund) => (
          <div key={refund.reference}>
            <dt>{words.komojuRefund}</dt>
            <dd>
              <bdi>{refund.reference}</bdi> ·{" "}
              {formatMoneyMinor(
                refund.amount.amountMinor,
                refund.amount.currency,
              )}
            </dd>
          </div>
        ))}
      </dl>
      {props.canRecord &&
      view.payments.some((payment) => payment.takesProviderRefundRecord) ? (
        <div className="commerce-dossier-actions">
          {view.payments
            .filter((payment) => payment.takesProviderRefundRecord)
            .map((payment) => (
              <Button
                key={payment.paymentId}
                onClick={() => setRecording(payment)}
              >
                {text.recordKomojuRefund}
              </Button>
            ))}
        </div>
      ) : null}
      {recording === null ? null : (
        <ProviderRefundDialog
          organisationId={organisationId}
          open
          orderId={view.orderId}
          orderRevision={view.orderRevision}
          refundableMinor={
            recording.amount.amountMinor - recording.refundedMinor
          }
          currency={recording.amount.currency}
          onClose={close}
          onProposed={proposed}
        />
      )}
    </section>
  );
}

/** The state of a payment in the words of the order page. */
function paymentStateLabel(text: OrdersText, state: string): string {
  const states = text.payments.states;
  switch (state) {
    case "captured":
    case "partially_refunded":
    case "refunded":
    case "authorized":
    case "pending":
    case "failed":
      return states[state];
    default:
      return state;
  }
}
