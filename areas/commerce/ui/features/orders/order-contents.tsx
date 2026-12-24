import React from "react";
import type { OrderPackingSlip } from "@kiji-kinetics/control-api";
import type { CommerceEntity } from "@kiji-kinetics/commerce-contracts";

import {
  orderGiftFactRows,
  orderGiftHeading,
} from "@kiji-kinetics/area-commerce-contract/ui/features/orders/order-gift";
import { Button, useLatestRead } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { orderGiftOfEntity } from "../commerce/entity-plane/entity-attribute-columns";
import { OrderLines } from "./order-lines";
import { ORDERS_MESSAGES } from "./orders-messages";
import { readOrderPackingSlip } from "./requests";

type Props = Readonly<{
  organisationId: string;
  /** The order's own id in Commerce; null for an order of another source. */
  orderId: string | null;
  entity: CommerceEntity;
  /** Staff who work the orders read the packing slip. */
  canOperate: boolean;
  /** The section of the order's own facts, between its products and its gift. */
  details: React.ReactNode;
}>;

/**
 * What an order holds, on its page: its products first, then its facts, then
 * its gift (Plan 190 phase 2). The record of an order names no product and
 * does not say where the noshi of a gift goes, so staff who work the orders
 * get both from one read of the packing slip. The page of another person, and
 * of an order of another source, has the facts and the gift of the record.
 */
export function OrderContents(props: Props): React.ReactNode {
  return props.canOperate && props.orderId !== null ? (
    <PlacedOrderContents {...props} orderId={props.orderId} />
  ) : (
    <>
      {props.details}
      <OrderGiftSection entity={props.entity} placed={null} />
    </>
  );
}

function PlacedOrderContents(
  props: Props & Readonly<{ orderId: string }>,
): React.ReactNode {
  const { organisationId, orderId } = props;
  const reader = React.useCallback(
    (signal: AbortSignal) =>
      readOrderPackingSlip(organisationId, orderId, signal),
    [organisationId, orderId],
  );
  const slip = useLatestRead(reader);
  const { read } = slip;
  return (
    <>
      <OrderProductsSection slip={slip} />
      {props.details}
      <OrderGiftSection
        entity={props.entity}
        placed={read.kind === "ready" ? read.value.gift : null}
      />
    </>
  );
}

function OrderProductsSection(
  props: Readonly<{
    slip: ReturnType<typeof useLatestRead<OrderPackingSlip>>;
  }>,
): React.ReactNode {
  const text = useMessages(ORDERS_MESSAGES);
  const titleId = React.useId();
  const { read, retry } = props.slip;
  return (
    <section className="commerce-dossier-section" aria-labelledby={titleId}>
      <h3 id={titleId}>{text.products.title}</h3>
      {read.kind === "ready" ? (
        <OrderLines
          className="commerce-order-lines"
          slip={read.value}
          caption={null}
          labelledBy={titleId}
        />
      ) : read.kind === "loading" ? (
        <p className="empty-state commerce-empty" role="status">
          {text.products.reading}
        </p>
      ) : (
        <div className="commerce-order-lines-failed" role="alert">
          <p>{text.products.notRead}</p>
          <Button onClick={() => void retry()}>{text.slip.tryAgain}</Button>
        </div>
      )}
    </section>
  );
}

/**
 * The gift of an order: the card message with its line breaks, the words of
 * the noshi, the name, and where the noshi goes when the packing slip read
 * has said it.
 */
function OrderGiftSection(
  props: Readonly<{
    entity: CommerceEntity;
    placed: OrderPackingSlip["gift"];
  }>,
): React.ReactNode {
  const language = useLanguage();
  const gift = props.placed ?? orderGiftOfEntity(props.entity);
  if (gift === null) return null;
  return (
    <section
      className="commerce-dossier-section commerce-order-gift"
      aria-labelledby="commerce-order-gift-title"
    >
      <h3 id="commerce-order-gift-title">{orderGiftHeading(language)}</h3>
      <dl className="commerce-fact-rows">
        {orderGiftFactRows(gift, language).map((row) => (
          <div key={row.id}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
