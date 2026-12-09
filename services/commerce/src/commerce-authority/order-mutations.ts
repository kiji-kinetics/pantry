// The mutations of returns and order edits, as the ledger commits them.
import {
  orderChangeAllocationWrite,
  writeInventoryAllocation,
} from "../checkout-persistence.ts";
import { writeFulfillment } from "../commerce-persistence.ts";
import type { CommerceDatabase } from "../database.ts";
import {
  insertReceiptMovement,
  updateInventoryPosition,
} from "../inventory-persistence.ts";
import { inventoryMovementObservations } from "./inventory.ts";
import {
  fulfillmentObservation,
  inventoryPositionObservation,
  orderObservation,
} from "./observations.ts";
import { insertOrderChange, writeOrderAfterRevision } from "./order-changes.ts";
import {
  type OrderEditCommitRequest,
  type OrderExchangeCommitRequest,
} from "./order-edits.ts";
import {
  type ReturnCommitRequest,
  writeReturn,
} from "../plugins/returns/index.ts";
import type { CommerceMutation } from "./ledger.ts";

export function returnMutation(
  request: ReturnCommitRequest,
  committedAt: string,
): CommerceMutation {
  const { command, merchant, record, restocks } = request;
  const commandKind =
    command.schemaVersion === "commerce.request-return.v1"
      ? ("request_return" as const)
      : command.schemaVersion === "commerce.authorize-return.v1"
        ? ("authorize_return" as const)
        : command.schemaVersion === "commerce.receive-return.v1"
          ? ("receive_return" as const)
          : ("close_return" as const);
  return {
    command,
    merchant,
    committedAt,
    commandKind,
    resource: { kind: "return", id: record.id, revision: record.revision },
    observations: restocks.flatMap(inventoryMovementObservations),
    write: (database) => {
      writeReturn(database, command.merchantId, record);
      for (const restock of restocks) {
        insertReceiptMovement(
          database,
          command.merchantId,
          restock.inventoryPosition.id,
          restock.movement,
        );
        updateInventoryPosition(
          database,
          command.merchantId,
          restock.inventoryPosition.revision - 1,
          restock.inventoryPosition,
        );
      }
    },
  };
}

export function orderEditMutation(
  request: OrderEditCommitRequest,
  committedAt: string,
): CommerceMutation {
  return orderChangeMutation(request, committedAt, "edit_order", (database) =>
    insertOrderChange(database, request.command.merchantId, request.edit),
  );
}

export function orderExchangeMutation(
  request: OrderExchangeCommitRequest,
  committedAt: string,
): CommerceMutation {
  return orderChangeMutation(
    request,
    committedAt,
    "exchange_order_lines",
    (database) => {
      insertOrderChange(database, request.command.merchantId, request.exchange);
      writeReturn(database, request.command.merchantId, request.returnRecord);
    },
  );
}

// An edit or an exchange writes the order, its fulfillment, the stock it
// moves, and then its own change record.
function orderChangeMutation(
  request: OrderEditCommitRequest | OrderExchangeCommitRequest,
  committedAt: string,
  commandKind: "edit_order" | "exchange_order_lines",
  writeChange: (database: CommerceDatabase) => void,
): CommerceMutation {
  const { command, merchant } = request;
  return {
    command,
    merchant,
    committedAt,
    commandKind,
    resource: {
      kind: "commerce_order",
      id: request.order.id,
      revision: request.order.revision,
    },
    observations: [
      orderObservation(request.order),
      fulfillmentObservation(request.fulfillment),
      ...request.positions.map(inventoryPositionObservation),
    ],
    write: (database) => {
      writeOrderAfterRevision(
        database,
        command.merchantId,
        request.order,
        request.previousOrderRevision,
      );
      writeFulfillment(database, command.merchantId, request.fulfillment);
      for (const allocation of request.allocations)
        writeInventoryAllocation(
          database,
          command.merchantId,
          orderChangeAllocationWrite(allocation),
          allocation,
        );
      for (const position of request.positions)
        updateInventoryPosition(
          database,
          command.merchantId,
          position.revision - 1,
          position,
        );
      writeChange(database);
    },
  };
}
