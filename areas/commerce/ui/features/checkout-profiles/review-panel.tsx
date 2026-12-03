import React from "react";

import type { ReviewAction } from "./model";
import { assertNever } from "@kiji-kinetics/std";
import type { CheckoutPaymentBinding } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { PaymentRoutesSummary } from "./payment-routes";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CHECKOUT_MESSAGES, type CheckoutText } from "./checkout-messages";

export function ReviewPanel(props: {
  readonly review: ReviewAction;
  readonly paymentBindings: readonly CheckoutPaymentBinding[];
  readonly busy: boolean;
  readonly onClose: React.MouseEventHandler<HTMLButtonElement>;
  readonly onConfirm: React.MouseEventHandler<HTMLButtonElement>;
}): React.ReactNode {
  const text = useMessages(CHECKOUT_MESSAGES);
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useLayoutEffect(focusReview.bind(null, heading), [
    props.review.kind,
    props.review.profile.profile.checkoutProfileId,
    props.review.profile.profile.revision,
  ]);
  return (
    <section
      className="checkout-profile-review"
      role="region"
      aria-labelledby="checkout-profile-review-title"
    >
      <div>
        <h3 id="checkout-profile-review-title" ref={heading} tabIndex={-1}>
          {reviewTitle(text.review, props.review)}
        </h3>
        <p>{reviewDescription(text.review, props.review)}</p>
      </div>
      <dl>
        <div>
          <dt>{text.profile}</dt>
          <dd>{props.review.profile.profile.name}</dd>
        </div>
        <div>
          <dt>{text.revisionLabel}</dt>
          <dd>{props.review.profile.profile.revision}</dd>
        </div>
        {props.review.kind === "activate" ? (
          <div>
            <dt>{text.storefront}</dt>
            <dd>{props.review.storefrontId}</dd>
          </div>
        ) : null}
        {props.review.kind === "retire" ? null : (
          <div>
            <dt>{text.paymentMethods}</dt>
            <dd>
              <PaymentRoutesSummary
                configuration={props.review.profile.profile.configuration}
                bindings={props.paymentBindings}
              />
            </dd>
          </div>
        )}
      </dl>
      <div className="checkout-profile-review-actions">
        <button type="button" onClick={props.onClose} disabled={props.busy}>
          {text.cancel}
        </button>
        <button
          type="button"
          className={
            props.review.kind === "retire"
              ? "checkout-profile-danger"
              : undefined
          }
          onClick={props.onConfirm}
          disabled={props.busy}
        >
          {reviewButtonLabel(text.review, props.review)}
        </button>
      </div>
    </section>
  );
}

function focusReview(
  heading: React.RefObject<HTMLHeadingElement | null>,
): () => void {
  const trigger = document.activeElement;
  heading.current?.focus({ preventScroll: true });
  heading.current
    ?.closest("section")
    ?.scrollIntoView({ block: "start", behavior: "auto" });
  return restoreReviewFocus.bind(null, trigger);
}

function restoreReviewFocus(trigger: Element | null): void {
  if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
}

function reviewTitle(
  text: CheckoutText["review"],
  review: ReviewAction,
): string {
  switch (review.kind) {
    case "publish":
      return text.publishTitle;
    case "activate":
      return text.activateTitle;
    case "retire":
      return text.retireTitle;
    default:
      return assertNever(review, "Unexpected checkout profile review");
  }
}

function reviewDescription(
  text: CheckoutText["review"],
  review: ReviewAction,
): string {
  switch (review.kind) {
    case "publish":
      return text.publishDescription;
    case "activate":
      return text.activateDescription;
    case "retire":
      return text.retireDescription;
    default:
      return assertNever(review, "Unexpected checkout profile review");
  }
}

function reviewButtonLabel(
  text: CheckoutText["review"],
  review: ReviewAction,
): string {
  switch (review.kind) {
    case "publish":
      return text.publish;
    case "activate":
      return text.activate;
    case "retire":
      return text.retire;
    default:
      return assertNever(review, "Unexpected checkout profile review");
  }
}
