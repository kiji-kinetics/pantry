import type {
  StockOperationDetails,
  StockOperationView,
  StockQuantity,
} from "@kiji-kinetics/control-api/portal/stock-operation";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "../commerce/commerce-messages";
import {
  GOVERNED_ACTION_MESSAGES,
  type GovernedActionText,
} from "./governed-action-messages";

type StockText = GovernedActionText["stock"];

function amount(value: StockQuantity): string {
  return COMMERCE_MESSAGES[portalLanguage()].amountName(
    (value.amount / 10 ** value.scale).toLocaleString(portalLocale(), {
      maximumFractionDigits: value.scale,
    }),
    value.unit,
  );
}

function time(value: string): string {
  return new Date(value).toLocaleString(portalLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

type Fact = readonly [label: string, value: string];

function facts(
  operation: StockOperationView,
  text: StockText,
): {
  readonly summary: string;
  readonly rows: readonly Fact[];
} {
  switch (operation.kind) {
    case "receive_stock":
      return {
        summary: text.receive(amount(operation.quantity), operation.itemName),
        rows: [
          [text.location, operation.locationName],
          ...(operation.lot.kind === "tracked"
            ? ([[text.lot, operation.lot.lotCode]] as const)
            : []),
          ...(operation.lot.kind === "tracked" &&
          operation.lot.expiresAt !== null
            ? ([[text.expires, time(operation.lot.expiresAt)]] as const)
            : []),
          [
            text.received,
            operation.receivedAt === null
              ? text.whenApproved
              : time(operation.receivedAt),
          ],
          [
            text.purchaseRequest,
            operation.purchaseRequestEntryId === null ? text.none : text.linked,
          ],
        ],
      };
    case "count_stock":
      return {
        summary:
          operation.change.kind === "count"
            ? text.setCounted(
                operation.itemName,
                amount(operation.change.observedQuantity),
              )
            : text.adjust(
                operation.change.direction === "increase",
                amount(operation.change.quantity),
                operation.itemName,
              ),
        rows: [
          [text.location, operation.locationName],
          ...(operation.target.kind === "lot"
            ? ([[text.lot, operation.target.lotCode]] as const)
            : []),
          [
            text.recordNow,
            operation.onHandAtProposal === null
              ? text.notRecorded
              : amount(operation.onHandAtProposal),
          ],
          ...(operation.change.kind === "adjustment"
            ? ([
                [text.type, text.adjustments[operation.change.reason]],
              ] as const)
            : []),
        ],
      };
    case "request_production":
      return {
        summary: text.make(amount(operation.quantity), operation.itemName),
        rows: [
          [text.location, operation.locationName],
          [text.recipe, operation.recipeName],
          [text.neededBy, time(operation.neededBy)],
        ],
      };
    case "advance_production_request":
      return {
        summary: text.advance(operation.itemName, operation.status),
        rows: [
          [text.quantity, amount(operation.quantity)],
          [text.neededBy, time(operation.neededBy)],
        ],
      };
    case "update_purchase_request":
      return {
        summary: text.recordPurchase(operation.itemName),
        rows: [
          [text.owner, operation.owner],
          [text.purchaseRequest, operation.purchaseRequestId],
          [
            text.expectedDelivery,
            operation.expectedDeliveryAt === null
              ? text.notKnown
              : time(operation.expectedDeliveryAt),
          ],
          ...(operation.notes === null
            ? []
            : ([[text.notes, operation.notes]] as const)),
        ],
      };
  }
}

/** The exact stock or purchasing change that the approval signs. */
export function StockOperationCard(input: {
  readonly details: StockOperationDetails;
}): React.JSX.Element {
  const messages = useMessages(GOVERNED_ACTION_MESSAGES);
  const { summary, rows } = facts(input.details.operation, messages.stock);
  return (
    <>
      <p className="action-summary">
        <strong>{summary}</strong>
      </p>
      <dl className="action-change-facts">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div>
          <dt>{messages.reason}</dt>
          <dd>{input.details.reason}</dd>
        </div>
      </dl>
    </>
  );
}
