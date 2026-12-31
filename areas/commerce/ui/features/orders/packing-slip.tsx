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
import { OrderLines } from "./order-lines";
import { ORDERS_MESSAGES, type OrdersText } from "./orders-messages";
import { readOrderPackingSlip } from "./requests";
import "./packing-slip.css";

type SlipText = OrdersText["slip"];
type Money = Readonly<{ amountMinor: number; currency: string }>;
type PrintTarget = "slip" | "card";

export function OrderPackingSlipRoute(
  props: Readonly<{
    organisationId: string;
    orderId: string;
    orderHref: string;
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
        <OrderLines
          className="packing-slip-lines"
          caption={text.lines}
          slip={slip}
        />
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

function cardLanguage(message: string): "ja" | undefined {
  return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(message)
    ? "ja"
    : undefined;
}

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

type TotalRow = Readonly<{ label: string; value: string; total: boolean }>;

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
