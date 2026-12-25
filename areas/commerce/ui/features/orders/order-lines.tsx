import React from "react";
import type { OrderPackingSlip } from "@kiji-kinetics/control-api";

import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { ORDERS_MESSAGES } from "./orders-messages";

/**
 * The products of one order, on its packing slip and on its page: what, how
 * many, and the prices. The packing slip of a gift has no prices.
 */
export function OrderLines(
  props: Readonly<{
    className: string;
    slip: OrderPackingSlip;
    /** The words over the table, or null when a heading of the page has them. */
    caption: string | null;
    labelledBy?: string;
  }>,
): React.ReactNode {
  const text = useMessages(ORDERS_MESSAGES).slip;
  const { slip } = props;
  const priced = slip.totals !== null;
  return (
    <table className={props.className} aria-labelledby={props.labelledBy}>
      {props.caption === null ? null : <caption>{props.caption}</caption>}
      <thead>
        <tr>
          <th scope="col">{text.item}</th>
          <th scope="col" data-numeric="">
            {text.quantity}
          </th>
          {priced ? (
            <>
              <th scope="col" data-numeric="" data-unit="">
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
                <td data-numeric="" data-unit="">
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

function money(
  amount: Readonly<{ amountMinor: number; currency: string }>,
): string {
  return formatMoneyMinor(amount.amountMinor, amount.currency);
}
