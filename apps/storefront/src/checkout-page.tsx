// The parts of the full-screen checkout page and of the order page (Plan 170):
// two columns, the steps on the left and the order on the right. On a phone
// the order is a bar at the top that opens.
import React from "react";
import {
  isDiscountCode,
  normalizeDiscountCode,
  type CommerceBuyerQuotedCheckoutV1,
} from "@kiji-kinetics/commerce-client";
import type { CheckoutPageCopy } from "./checkout-copy.ts";
import { money } from "./storefront-basket.tsx";

export type CheckoutReviewLine = Readonly<{
  key: string;
  label: string;
  detail: string;
  quantity: number;
  total: Readonly<{ amountMinor: number; currency: string }>;
  imageUrl?: string;
}>;

type Money = Readonly<{ amountMinor: number; currency: string }>;

type QuoteTotals = CommerceBuyerQuotedCheckoutV1["quote"]["totals"];

/** What the right column adds up. Before the quote only the items are known. */
export type CheckoutTotals =
  | Readonly<{ kind: "basket"; subtotal: Money; shipping: boolean }>
  | Readonly<{ kind: "quote"; totals: QuoteTotals; shipping: boolean }>
  | Readonly<{ kind: "paid"; total: Money }>;

/** The header, the two columns and the way back. */
export function CheckoutLayout(
  props: Readonly<{
    shopName: string;
    homeHref: string;
    /** Absent: an order page has its own heading. */
    title?: string | undefined;
    back?: Readonly<{ label: string; onBack: () => void }> | undefined;
    tools: React.ReactNode;
    order: React.ReactNode;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <>
      <header className="checkout-head">
        <div>
          <a className="checkout-shop" href={props.homeHref}>
            {props.shopName}
          </a>
        </div>
        <div>
          <div className="checkout-tools">{props.tools}</div>
        </div>
      </header>
      <main id="main" className="checkout-columns" tabIndex={-1}>
        <div className="checkout-steps">
          <div className="checkout-column">
            {props.title === undefined ? null : (
              <h1 className="sr-only" tabIndex={-1}>
                {props.title}
              </h1>
            )}
            {props.back === undefined ? null : (
              <button
                className="checkout-back"
                type="button"
                onClick={props.back.onBack}
              >
                <span aria-hidden="true">←</span> {props.back.label}
              </button>
            )}
            {props.children}
          </div>
        </div>
        {props.order}
      </main>
    </>
  );
}

/** One step of the left column, under its own heading. */
export function CheckoutSection(
  props: Readonly<{
    id: string;
    heading: string;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <section className="checkout-section" aria-labelledby={props.id}>
      <h2 id={props.id}>{props.heading}</h2>
      {props.children}
    </section>
  );
}

export type CheckoutAnswer = Readonly<{
  label: string;
  value: React.ReactNode;
  /** Absent: the buyer cannot change it now. */
  onChange?: () => void;
}>;

/** The steps that the buyer completed, each with a way to change it. */
export function CheckoutAnswers(
  props: Readonly<{
    copy: CheckoutPageCopy;
    answers: readonly CheckoutAnswer[];
  }>,
): React.ReactNode {
  return (
    <dl className="checkout-answers">
      {props.answers.map((answer) => (
        <div key={answer.label}>
          <dt>{answer.label}</dt>
          <dd>{answer.value}</dd>
          {answer.onChange === undefined ? null : (
            <dd className="checkout-answer-change">
              <button
                type="button"
                aria-label={props.copy.changeLabel.replace(
                  "{label}",
                  answer.label,
                )}
                onClick={answer.onChange}
              >
                {props.copy.change}
              </button>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** The right column: the lines and what they add up to. */
export function CheckoutOrder(
  props: Readonly<{
    copy: CheckoutPageCopy;
    lines: readonly CheckoutReviewLine[];
    totals: CheckoutTotals;
    pictures: boolean;
    /** The field of a discount code, above the totals. */
    code?: React.ReactNode;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  const { copy, totals } = props;
  const [open, setOpen] = React.useState(false);
  const bodyId = React.useId();
  return (
    <aside className="checkout-order" aria-label={copy.order}>
      <div className="checkout-column">
        <button
          className="checkout-order-bar"
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          <span>{open ? copy.hideOrder : copy.showOrder}</span>
          <strong>{money(shownTotal(totals))}</strong>
        </button>
        <div
          className="checkout-order-body"
          id={bodyId}
          data-open={open ? "true" : "false"}
        >
          <div>
            <ul className="checkout-lines">
              {props.lines.map(renderCheckoutLine.bind(null, props.pictures))}
            </ul>
            {props.code}
            <CheckoutTotalsList copy={copy} totals={totals} />
            {props.children}
          </div>
        </div>
      </div>
    </aside>
  );
}

/**
 * One discount code: a field to apply it, then the code with a way to remove
 * it. It can be inside the form of a step, so it is no form of its own.
 */
export function DiscountCodeField(
  props: Readonly<{
    copy: CheckoutPageCopy;
    code: string | undefined;
    /** The quote does not exist yet, so nobody checked the code. */
    unchecked: boolean;
    disabled: boolean;
    place: "order" | "steps";
    onChange: (code: string | undefined) => void;
  }>,
): React.ReactNode {
  const { copy, code } = props;
  const [draft, setDraft] = React.useState("");
  const [invalid, setInvalid] = React.useState(false);
  const id = React.useId();
  const apply = (): void => {
    const valid = isDiscountCode(draft);
    setInvalid(!valid && draft.trim().length > 0);
    if (!valid) return;
    setDraft("");
    props.onChange(normalizeDiscountCode(draft));
  };
  return (
    <div className="checkout-code" data-place={props.place}>
      {code === undefined ? (
        <div className="field">
          <label htmlFor={id}>{copy.discountCode}</label>
          <span className="checkout-code-row">
            <input
              id={id}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              disabled={props.disabled}
              aria-invalid={invalid ? "true" : undefined}
              aria-describedby={invalid ? `${id}-error` : undefined}
              value={draft}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                setInvalid(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                apply();
              }}
            />
            <button
              className="secondary-button"
              type="button"
              disabled={props.disabled}
              onClick={apply}
            >
              {copy.applyCode}
            </button>
          </span>
          {invalid ? (
            <small className="field-error" id={`${id}-error`} role="alert">
              {copy.codeInvalid}
            </small>
          ) : null}
        </div>
      ) : (
        <p className="checkout-code-applied">
          <span>{copy.discountCode}</span>
          <strong>{code}</strong>
          <button
            type="button"
            disabled={props.disabled}
            aria-label={copy.removeCode.replace("{code}", code)}
            onClick={() => props.onChange(undefined)}
          >
            <span aria-hidden="true">×</span>
          </button>
          {props.unchecked ? <small>{copy.codeLater}</small> : null}
        </p>
      )}
    </div>
  );
}

function shownTotal(totals: CheckoutTotals): Money {
  switch (totals.kind) {
    case "basket":
      return totals.subtotal;
    case "quote":
      return totals.totals.total;
    case "paid":
      return totals.total;
  }
}

function renderCheckoutLine(
  pictures: boolean,
  line: CheckoutReviewLine,
): React.ReactNode {
  return (
    <li key={line.key}>
      {pictures ? (
        <span className="checkout-line-picture">
          {line.imageUrl === undefined ? (
            <span aria-hidden="true">{line.label.slice(0, 1)}</span>
          ) : (
            <img src={line.imageUrl} alt="" width={128} height={128} />
          )}
          <b>
            <span className="sr-only">×</span>
            {line.quantity}
          </b>
        </span>
      ) : (
        <span className="checkout-line-count">{line.quantity} ×</span>
      )}
      <span className="checkout-line-name">
        <strong>{line.label}</strong>
        {line.detail.length === 0 ? null : <small>{line.detail}</small>}
      </span>
      <span className="checkout-line-total">{money(line.total)}</span>
    </li>
  );
}

function CheckoutTotalsList(
  props: Readonly<{ copy: CheckoutPageCopy; totals: CheckoutTotals }>,
): React.ReactNode {
  const { copy, totals } = props;
  switch (totals.kind) {
    case "basket":
      return (
        <dl className="checkout-totals">
          {totals.shipping ? (
            <>
              <TotalsRow label={copy.subtotal} value={money(totals.subtotal)} />
              <TotalsRow label={copy.delivery} value={copy.deliveryLater} />
            </>
          ) : (
            <TotalsRow
              label={copy.total}
              value={money(totals.subtotal)}
              total
            />
          )}
        </dl>
      );
    case "paid":
      return (
        <dl className="checkout-totals">
          <TotalsRow label={copy.total} value={money(totals.total)} total />
        </dl>
      );
    case "quote": {
      const { subtotal, discount, shipping, duty, tax, total, taxIncluded } =
        totals.totals;
      return (
        <dl className="checkout-totals">
          <TotalsRow
            label={copy.subtotal}
            value={money(
              discount === undefined
                ? subtotal
                : {
                    ...subtotal,
                    amountMinor: subtotal.amountMinor + discount.amountMinor,
                  },
            )}
          />
          {discount === undefined || discount.amountMinor === 0 ? null : (
            <TotalsRow label={copy.discount} value={`−${money(discount)}`} />
          )}
          {totals.shipping ? (
            <TotalsRow label={copy.delivery} value={money(shipping)} />
          ) : null}
          {duty.amountMinor === 0 ? null : (
            <TotalsRow label={copy.duty} value={money(duty)} />
          )}
          {/* A tax that the listed prices include is a part of the total. */}
          {taxIncluded === true ? null : (
            <TotalsRow label={copy.tax} value={money(tax)} />
          )}
          <TotalsRow label={copy.total} value={money(total)} total />
          {taxIncluded === true ? (
            <TotalsRow label={copy.taxIncluded} value={money(tax)} quiet />
          ) : null}
        </dl>
      );
    }
  }
}

function TotalsRow(
  props: Readonly<{
    label: string;
    value: string;
    total?: boolean;
    quiet?: boolean;
  }>,
): React.ReactNode {
  return (
    <div
      className={
        props.total === true
          ? "checkout-total"
          : props.quiet === true
            ? "checkout-total-note"
            : undefined
      }
    >
      <dt>{props.label}</dt>
      <dd>{props.value}</dd>
    </div>
  );
}

/** A step that waits for an answer of the shop or of the provider. */
export function CheckoutWait(
  props: Readonly<{ heading: string; detail: string }>,
): React.ReactNode {
  return (
    <CheckoutSection id="payment-heading" heading={props.heading}>
      <div className="checkout-wait" aria-busy="true">
        <div className="progress-line" aria-hidden="true" />
        <p>{props.detail}</p>
      </div>
    </CheckoutSection>
  );
}
