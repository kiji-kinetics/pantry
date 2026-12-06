import React from "react";

import { useMessages } from "@kiji-kinetics/ui/language";
import { formatMenuPrice } from "./menu-price-details";
import { GOVERNED_ACTION_MESSAGES } from "./governed-action-messages";
import {
  menuPriceChangeKind,
  type MenuPriceDetails,
  type MenuPriceSideDetails,
} from "@kiji-kinetics/control-api/portal/menu-price-details";

function PriceSide(input: {
  readonly side: MenuPriceSideDetails;
}): React.JSX.Element {
  const text = useMessages(GOVERNED_ACTION_MESSAGES).menuPrice;
  const { side } = input;
  return (
    <span className="menu-price-side">
      {side.compareAtPrice === null ? null : (
        <>
          <s aria-label={text.was(formatMenuPrice(side.compareAtPrice))}>
            {formatMenuPrice(side.compareAtPrice)}
          </s>{" "}
        </>
      )}
      <strong>{formatMenuPrice(side.price)}</strong>
    </span>
  );
}

/**
 * The change card's body: the item, and the price that the boards show now
 * and after the approval, side by side.
 */
export function MenuPriceChangeDetails(input: {
  readonly details: MenuPriceDetails;
}): React.JSX.Element {
  const text = useMessages(GOVERNED_ACTION_MESSAGES).menuPrice;
  const { details } = input;
  const kind = menuPriceChangeKind(details);
  return (
    <>
      <p className="action-summary">
        <span>{text.kinds[kind]}</span>:{" "}
        <strong>
          <bdi>{details.itemName}</bdi>
        </strong>
      </p>
      <dl className="action-change-facts menu-price-change" data-change={kind}>
        <div>
          <dt>{text.before}</dt>
          <dd data-side="before">
            <PriceSide side={details.before} />
          </dd>
        </div>
        <div>
          <dt>{text.after}</dt>
          <dd data-side="after">
            <PriceSide side={details.after} />
          </dd>
        </div>
        <div>
          <dt>{text.showsOn}</dt>
          <dd>{text.everywhere}</dd>
        </div>
      </dl>
    </>
  );
}
