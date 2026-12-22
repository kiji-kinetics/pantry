import React from "react";
import { ArrowLeft } from "lucide-react";
import type { OrderPackingSlip } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";

import { orderGiftFactRows } from "@kiji-kinetics/area-commerce-contract/ui/features/orders/order-gift";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  formatAbsoluteTime,
  formatMoneyMinor,
} from "@kiji-kinetics/ui/formatting";
import { Button, useLatestRead } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  EmptyState,
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import { PageLink } from "@kiji-kinetics/ui/page-link";
import { formatCommerceDate } from "../commerce/entity-plane/presentation";
import { ORDERS_MESSAGES, type OrdersText } from "./orders-messages";
import { readOrderPackingSlip } from "./requests";
import "./packing-slip.css";

type SlipText = OrdersText["slip"];
type Money = Readonly<{ amountMinor: number; currency: string }>;
type PrintTarget = "slip" | "card";

/**
 * The packing slip of one order (Plan 190 phase 2), at
 * `/orders/:id/packing-slip`: the paper that goes into the box. It lists the
 * shop, the order, how the order reaches the buyer and the lines. The slip of
 * a gift order shows no price and no total, and it tells the packer which
 * noshi to put where. "Print card" prints the buyer's message alone, on a
 * card of 100 mm × 148 mm.
 *
 * The browser prints: the page marks the paper that goes to the printer
 * (`data-printed`), and the print styles leave only that paper on the page.
 */
export function OrderPackingSlipRoute(
  props: Readonly<{
    organisationId: string;
    orderId: string;
    /** The page of the order. */
    orderHref: string;
    /** The name on the slip when the shop of the order has none. */
    shopName: string;
  }>,
): React.ReactNode {
  const { organisationId, orderId } = props;
  const language = useLanguage();
  const text = ORDERS_MESSAGES[language].slip;
  const reader = React.useCallback(
    (signal: AbortSignal) =>
      readOrderPackingSlip(organisationId, orderId, signal),
    [organisationId, orderId],
  );
  const { read, retry } = useLatestRead(reader);
  const [printing, print] = usePrint();
  const back = (
    <PageLink className="packing-slip-back" to={props.orderHref}>
      <ArrowLeft size={16} aria-hidden="true" />
      {text.backToOrder}
    </PageLink>
  );
  if (read.kind === "loading") return <PageSkeleton label={text.reading} />;
  if (read.kind === "failed")
    return read.error instanceof ControlApiError &&
      read.error.status === 404 ? (
      <EmptyState title={text.title} detail={text.notFound} action={back} />
    ) : (
      <RecoverableError
        message={text.notRead}
        action={<Button onClick={() => void retry()}>{text.tryAgain}</Button>}
      />
    );
  const slip = read.value;
  const message = slip.gift?.message ?? null;
  return (
    <section
      className="portal-band packing-slip"
      aria-labelledby="portal-page-title"
    >
      <div className="packing-slip-bar">
        {back}
        <div className="packing-slip-actions">
          {message === null ? null : (
            <Button onClick={() => print("card")}>{text.printCard}</Button>
          )}
          <Button variant="primary" onClick={() => print("slip")}>
            {text.print}
          </Button>
        </div>
      </div>
      <article
        className="packing-slip-paper packing-slip-sheet"
        data-printed={printing === "card" ? undefined : ""}
      >
        <header className="packing-slip-head">
          <p className="packing-slip-shop">{slip.shopName ?? props.shopName}</p>
          <h1 id="portal-page-title" tabIndex={-1}>
            {text.title}
          </h1>
        </header>
        <dl className="packing-slip-facts">
          {slipFacts(slip, text).map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
        <SlipLines slip={slip} text={text} />
        {slip.totals === null ? null : (
          <dl className="packing-slip-totals">
            {slipTotals(slip.totals, text).map((row) => (
              <div key={row.label} data-total={row.total ? "" : undefined}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {slip.gift === null ? null : (
          <section
            className="packing-slip-gift"
            aria-labelledby="packing-slip-gift-title"
          >
            <h2 id="packing-slip-gift-title">{text.giftInstructions}</h2>
            <dl className="packing-slip-facts">
              {orderGiftFactRows(slip.gift, language).map((row) => (
                <div key={row.id} data-prose={row.prose ? "" : undefined}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </article>
      {slip.gift === null ? null : (
        <p className="packing-slip-note">{text.giftNoPrices}</p>
      )}
      {message === null ? null : (
        <section
          className="packing-slip-card-preview"
          aria-labelledby="packing-slip-card-title"
        >
          <h2 id="packing-slip-card-title">{text.cardPreview}</h2>
          <div
            className="packing-slip-paper packing-slip-card"
            data-printed={printing === "card" ? "" : undefined}
          >
            <p lang={cardLanguage(message)}>{message}</p>
          </div>
          <p className="packing-slip-note">{text.cardNote}</p>
        </section>
      )}
    </section>
  );
}

/**
 * The language of a card message with kana, whatever the language of the
 * Portal: the browser then breaks its lines between phrases.
 */
function cardLanguage(message: string): "ja" | undefined {
  return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(message)
    ? "ja"
    : undefined;
}

/**
 * Prints one paper of the page. The paper is marked before the browser opens
 * its print dialog, and the slip is the marked paper again after it, so that
 * the browser's own Print command prints the slip. Each click prints, also in
 * a browser that does not say when its dialog closed.
 */
function usePrint(): readonly [
  PrintTarget | null,
  (target: PrintTarget) => void,
] {
  const [request, setRequest] = React.useState<Readonly<{
    target: PrintTarget;
  }> | null>(null);
  React.useEffect(() => {
    if (request === null) return undefined;
    const done = (): void => setRequest(null);
    window.addEventListener("afterprint", done);
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [request]);
  const print = React.useCallback(
    (target: PrintTarget): void => setRequest({ target }),
    [],
  );
  return [request?.target ?? null, print];
}

type SlipFact = Readonly<{ label: string; value: string }>;

/**
 * The order, its date, and how it reaches the buyer. The slip goes to the
 * buyer, so its number is the number on the buyer's order page, under the
 * name that the page gives it: a pickup code or an order number.
 */
function slipFacts(slip: OrderPackingSlip, text: SlipText): SlipFact[] {
  const { handover } = slip;
  const facts: SlipFact[] = [
    {
      label: handover?.kind === "pickup" ? text.pickupCode : text.order,
      value: slip.code,
    },
  ];
  if (slip.placedAt !== null)
    facts.push({
      label: text.placed,
      value: formatAbsoluteTime(Date.parse(slip.placedAt)),
    });
  if (handover?.kind === "pickup")
    facts.push({
      label: text.pickup,
      value: formatAbsoluteTime(Date.parse(handover.at)),
    });
  if (handover?.kind === "shipping") {
    if (handover.shipOn !== null)
      facts.push({
        label: text.shipOn,
        value: formatCommerceDate(handover.shipOn),
      });
    // A shop with no delivery schedule asks the buyer for no date.
    if (handover.shipOn !== null || handover.date !== null)
      facts.push({ label: text.delivery, value: deliveryText(handover, text) });
  }
  return facts;
}

function deliveryText(
  handover: Variant<NonNullable<OrderPackingSlip["handover"]>, "shipping">,
  text: SlipText,
): string {
  if (handover.date === null) return text.deliveryAnyDay;
  const date = formatCommerceDate(handover.date);
  return handover.slot === null
    ? date
    : text.deliveryWithSlot(date, handover.slot);
}

/** The lines of the order; the prices are absent on the slip of a gift. */
function SlipLines(
  props: Readonly<{ slip: OrderPackingSlip; text: SlipText }>,
): React.ReactNode {
  const { slip, text } = props;
  const priced = slip.totals !== null;
  return (
    <table className="packing-slip-lines">
      <caption>{text.lines}</caption>
      <thead>
        <tr>
          <th scope="col">{text.item}</th>
          <th scope="col" data-numeric="">
            {text.quantity}
          </th>
          {priced ? (
            <>
              <th scope="col" data-numeric="">
                {text.unitPrice}
              </th>
              <th scope="col" data-numeric="">
                {text.amount}
              </th>
            </>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {slip.lines.map((line, index) => (
          <tr key={index}>
            <th scope="row">
              {line.title}
              {line.choices.length === 0 ? null : (
                <small>{line.choices.join(", ")}</small>
              )}
            </th>
            <td data-numeric="">{line.quantity}</td>
            {priced ? (
              <>
                <td data-numeric="">
                  {line.price === null ? null : money(line.price.unit)}
                </td>
                <td data-numeric="">
                  {line.price === null ? null : money(line.price.total)}
                </td>
              </>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type TotalRow = Readonly<{ label: string; value: string; total: boolean }>;

/** The sums of the order; a part of zero is left out. */
function slipTotals(
  totals: NonNullable<OrderPackingSlip["totals"]>,
  text: SlipText,
): TotalRow[] {
  const rows: TotalRow[] = [
    { label: text.subtotal, value: money(totals.subtotal), total: false },
  ];
  const part = (label: string, amount: Money, sign: 1 | -1 = 1): void => {
    if (amount.amountMinor !== 0)
      rows.push({
        label,
        value: money({ ...amount, amountMinor: sign * amount.amountMinor }),
        total: false,
      });
  };
  part(text.discount, totals.discount, -1);
  part(text.shipping, totals.shipping);
  part(totals.taxIncluded ? text.taxIncluded : text.tax, totals.tax);
  rows.push({ label: text.total, value: money(totals.total), total: true });
  return rows;
}

function money(amount: Money): string {
  return formatMoneyMinor(amount.amountMinor, amount.currency);
}
