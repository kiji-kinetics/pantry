// The order page (Plan 170): the thank-you page after a payment, and the
// status page that the private link opens later.
import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type { CheckoutPageCopy } from "./checkout-copy.ts";
import type { PaymentReviewPresentation } from "./order-presentation.ts";
import { orderQrSvg } from "./checkout-recovery.ts";
import type { BuyerTimelineItem, Feedback } from "./storefront-types.ts";
import { FeedbackView } from "./storefront-views.tsx";

export type OrderStatusPresentation = Readonly<{
  title: string;
  detail: string;
  nextAction: string;
  timeline: readonly BuyerTimelineItem[];
  complete: boolean;
}>;

/** One fact of the order: each line of it is a line on the page. */
export type OrderFact = Readonly<{
  label: string;
  lines: readonly string[];
}>;

export type OrderHandoff =
  | Readonly<{ kind: "standard" }>
  | Readonly<{
      kind: "pickup_kiosk";
      heading: string;
      detail: string;
      clearLabel: string;
      confirmHeading: string;
      confirmDetail: string;
      confirmClear: string;
      confirmKeep: string;
      onClear: () => void;
    }>;

export function OrderPage(
  props: Readonly<{
    copy: CheckoutPageCopy;
    eyebrow: string;
    status: OrderStatusPresentation;
    orderCode: Readonly<{ label: string; value: string }>;
    lastUpdated: string;
    paymentReview?: PaymentReviewPresentation;
    /** Where the buyer picks the order up. */
    place?: React.ReactNode;
    facts: readonly OrderFact[];
    /** The gift of the order, under its own heading. */
    gift?: Readonly<{ heading: string; details: React.ReactNode }> | undefined;
    /** The carrier's page of this parcel. */
    trackingUrl?: string;
    returnUrl: string;
    homeHref: string;
    feedback: Feedback;
    onRefresh: () => void;
    onCopyLink: () => void;
    handoff: OrderHandoff;
  }>,
): React.ReactNode {
  const { copy, status, paymentReview } = props;
  return (
    <>
      <div className="order-head">
        <span
          className={
            status.complete ? "order-ring order-ring-complete" : "order-ring"
          }
          aria-hidden="true"
        />
        <div>
          <p className="eyebrow">{props.eyebrow}</p>
          <h1 tabIndex={-1}>{status.title}</h1>
          <p>{status.detail}</p>
        </div>
      </div>
      <section
        aria-atomic="true"
        aria-labelledby={
          paymentReview === undefined
            ? undefined
            : "payment-review-status-heading"
        }
        aria-live="polite"
        className="order-review"
        role="status"
      >
        {paymentReview === undefined ? null : (
          <>
            <h2 id="payment-review-status-heading">{paymentReview.title}</h2>
            <p>{paymentReview.detail}</p>
            <p>{paymentReview.nextAction}</p>
          </>
        )}
      </section>
      <section className="order-panel" aria-label={copy.progress}>
        <div className="order-code">
          <span>{props.orderCode.label}</span>
          <strong>{props.orderCode.value}</strong>
        </div>
        <ol className="order-steps">{status.timeline.map(renderOrderStep)}</ol>
        <p className="order-next">
          <span>{copy.nextAction}</span>
          <strong>{status.nextAction}</strong>
          <small>
            {copy.lastUpdated} {props.lastUpdated}
          </small>
        </p>
        {props.trackingUrl === undefined ? null : (
          <a
            className="primary-button order-track"
            href={props.trackingUrl}
            rel="noreferrer"
            target="_blank"
          >
            {copy.track}
          </a>
        )}
        <FeedbackView feedback={props.feedback} />
        {status.complete ? null : (
          <button
            className="text-button"
            type="button"
            onClick={props.onRefresh}
          >
            {copy.refreshStatus}
          </button>
        )}
      </section>
      {props.place}
      <section className="order-panel" aria-labelledby="order-details-heading">
        <h2 id="order-details-heading">{copy.details}</h2>
        <dl className="order-facts">
          {props.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              {fact.lines.map((line) => (
                <dd key={line}>{line}</dd>
              ))}
            </div>
          ))}
        </dl>
      </section>
      {props.gift === undefined ? null : (
        <section className="order-panel" aria-labelledby="order-gift-heading">
          <h2 id="order-gift-heading">{props.gift.heading}</h2>
          {props.gift.details}
        </section>
      )}
      <section className="order-panel" aria-labelledby="return-order-url-label">
        <h2 id="return-order-url-label">{copy.orderLink}</h2>
        <div className="order-link-share">
          <div
            className="order-qr"
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: orderQrSvg(props.returnUrl) }}
          />
          <div className="order-link-copy">
            <p>{copy.orderLinkQr}</p>
            <input
              aria-labelledby="return-order-url-label"
              id="return-order-url"
              readOnly
              value={props.returnUrl}
              onFocus={selectReturnUrl}
            />
            <button
              className="secondary-button order-copy-button"
              type="button"
              onClick={props.onCopyLink}
            >
              {copy.copyLink}
            </button>
          </div>
        </div>
        <p className="checkout-note">{copy.orderLinkDetail}</p>
      </section>
      <KioskHandoffView handoff={props.handoff} />
      {props.handoff.kind === "standard" ? (
        <a className="secondary-button order-home" href={props.homeHref}>
          {copy.newOrder}
        </a>
      ) : null}
    </>
  );
}

function renderOrderStep(item: BuyerTimelineItem): React.ReactNode {
  return (
    <li
      data-state={item.state}
      key={item.label}
      aria-current={item.state === "current" ? "step" : undefined}
    >
      {item.label}
    </li>
  );
}

function selectReturnUrl(event: React.FocusEvent<HTMLInputElement>): void {
  event.currentTarget.select();
}

class KioskHandoffView extends React.Component<
  Readonly<{ handoff: OrderHandoff }>,
  Readonly<{ confirming: boolean }>
> {
  state = { confirming: false };

  requestClear = (): void => {
    this.setState({ confirming: true });
  };

  keepOrder = (): void => {
    this.setState({ confirming: false });
  };

  confirmClear = (): void => {
    const handoff = this.props.handoff;
    if (handoff.kind !== "pickup_kiosk") return;
    this.setState({ confirming: false });
    handoff.onClear();
  };

  render(): React.ReactNode {
    const handoff = this.props.handoff;
    switch (handoff.kind) {
      case "standard":
        return null;
      case "pickup_kiosk":
        if (this.state.confirming) {
          return (
            <section className="kiosk-handoff kiosk-handoff-confirming">
              <div>
                <h2>{handoff.confirmHeading}</h2>
                <p>{handoff.confirmDetail}</p>
              </div>
              <button
                className="primary-button"
                type="button"
                onClick={this.confirmClear}
              >
                {handoff.confirmClear}
              </button>
              <button
                className="text-button"
                type="button"
                onClick={this.keepOrder}
              >
                {handoff.confirmKeep}
              </button>
            </section>
          );
        }
        return (
          <section className="kiosk-handoff">
            <div>
              <h2>{handoff.heading}</h2>
              <p>{handoff.detail}</p>
            </div>
            <button
              className="secondary-button"
              type="button"
              onClick={this.requestClear}
            >
              {handoff.clearLabel}
            </button>
          </section>
        );
      default:
        return assertNever(handoff, "Unhandled storefront state");
    }
  }
}
