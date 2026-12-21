import React from "react";
import type { CommerceEntity } from "@kiji-kinetics/commerce-contracts";

import {
  orderGiftFactRows,
  orderGiftHeading,
} from "@kiji-kinetics/area-commerce-contract/ui/features/orders/order-gift";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { orderGiftOfEntity } from "../commerce/entity-plane/entity-attribute-columns";
import { readOrderPackingSlip } from "./requests";

/**
 * The gift of an order on the order's page (Plan 190 phase 2): the card
 * message with its line breaks, the words of the noshi, the name, and where
 * the noshi goes. The record gives the gift at once. Where the noshi goes
 * depends on how the order reaches the buyer, which the packing slip read
 * says, so staff who work the orders get that line after the read.
 */
export function OrderGiftSection(
  props: Readonly<{
    organisationId: string;
    /** The order's own id in Commerce; null for an order of another source. */
    orderId: string | null;
    entity: CommerceEntity;
    /** Staff who work the orders read the packing slip. */
    canOperate: boolean;
  }>,
): React.ReactNode {
  const recorded = orderGiftOfEntity(props.entity);
  if (recorded === null) return null;
  return props.canOperate && props.orderId !== null ? (
    <PlacedOrderGift
      organisationId={props.organisationId}
      orderId={props.orderId}
      recorded={recorded}
    />
  ) : (
    <OrderGiftFactsSection gift={recorded} />
  );
}

type Gift = NonNullable<ReturnType<typeof orderGiftOfEntity>>;

function PlacedOrderGift(
  props: Readonly<{ organisationId: string; orderId: string; recorded: Gift }>,
): React.ReactNode {
  const { organisationId, orderId } = props;
  const reader = React.useCallback(
    (signal: AbortSignal) =>
      readOrderPackingSlip(organisationId, orderId, signal),
    [organisationId, orderId],
  );
  const { read } = useLatestRead(reader);
  const placed = read.kind === "ready" ? read.value.gift : null;
  return <OrderGiftFactsSection gift={placed ?? props.recorded} />;
}

function OrderGiftFactsSection(
  props: Readonly<{ gift: Gift }>,
): React.ReactNode {
  const language = useLanguage();
  return (
    <section
      className="commerce-dossier-section commerce-order-gift"
      aria-labelledby="commerce-order-gift-title"
    >
      <h3 id="commerce-order-gift-title">{orderGiftHeading(language)}</h3>
      <dl className="commerce-facts">
        {orderGiftFactRows(props.gift, language).map((row) => (
          <div
            key={row.id}
            className={row.prose ? "commerce-fact-prose" : undefined}
          >
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
