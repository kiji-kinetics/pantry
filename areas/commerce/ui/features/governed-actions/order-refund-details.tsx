import React from "react";

import { formatMoneyMinorEnglish as money } from "@kiji-kinetics/ui/formatting";

import type { CommerceActionDetails } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import type { Variant } from "@kiji-kinetics/type-utils";

/** The exact money that goes back, and where it comes from on the order. */
export function OrderRefundDetails(input: {
  readonly details: Variant<CommerceActionDetails, "refund_order">;
}): React.JSX.Element {
  const { details } = input;
  const taxes = new Map(
    details.taxes.map((tax) => [tax.orderLineId, tax.amountMinor]),
  );
  return (
    <>
      <p className="action-summary">
        <span>
          {details.providerRefundReference !== null
            ? "Refund made in KOMOJU"
            : details.wholeOrder
              ? "Refund the whole order"
              : "Refund"}
        </span>
        : <strong>{money(details.amountMinor, details.currency)}</strong>
      </p>
      <dl className="action-change-facts">
        {details.lines.map((line) => (
          <div key={line.orderLineId}>
            <dt>
              <bdi>{line.title}</bdi>
            </dt>
            <dd>
              {money(
                line.amountMinor + (taxes.get(line.orderLineId) ?? 0),
                details.currency,
              )}
            </dd>
          </div>
        ))}
        {details.shippingMinor > 0 ? (
          <div>
            <dt>Shipping</dt>
            <dd>{money(details.shippingMinor, details.currency)}</dd>
          </div>
        ) : null}
        {details.providerRefundReference === null ? null : (
          <div>
            <dt>KOMOJU refund</dt>
            <dd>
              <bdi>{details.providerRefundReference}</bdi>
            </dd>
          </div>
        )}
        <div>
          <dt>Reason</dt>
          <dd>
            <bdi>{details.reason}</bdi>
          </dd>
        </div>
      </dl>
    </>
  );
}

/** A payment that placed no order, and what staff did for it. */
export function CaptureResolutionDetails(input: {
  readonly details: Variant<CommerceActionDetails, "resolve_unplaced_capture">;
}): React.JSX.Element {
  const { details } = input;
  return (
    <>
      <p className="action-summary">
        <span>
          {details.resolution === "refunded"
            ? "Refunded in the provider's dashboard"
            : "Order made by hand"}
        </span>
        : <strong>{money(details.amountMinor, details.currency)}</strong>
      </p>
      <dl className="action-change-facts">
        <div>
          <dt>Provider payment</dt>
          <dd>
            <bdi>{details.providerPaymentReference}</bdi>
          </dd>
        </div>
        {details.note === null ? null : (
          <div>
            <dt>Note</dt>
            <dd>
              <bdi>{details.note}</bdi>
            </dd>
          </div>
        )}
      </dl>
    </>
  );
}
