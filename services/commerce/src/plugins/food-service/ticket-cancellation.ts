import {
  parsePreparationTicket,
  type CommerceAggregateObservationV1,
  type CommercePreparationTicketV1,
} from "@kiji-kinetics/commerce-client";
import {
  commerceTransition,
  type CommerceInvalidTransition,
} from "@kiji-kinetics/commerce-contracts";

import type { CommerceDatabase } from "../../database.ts";
import { projectFoodServiceEntity } from "../../entity-plane/food-service-integration.ts";
import {
  foodServiceObservation,
  readFoodServiceResources,
  writeFoodServiceResource,
} from "./food-service-store.ts";

type TicketCancellationPlan =
  | Readonly<{
      kind: "planned";
      tickets: readonly CommercePreparationTicketV1[];
    }>
  | Readonly<{
      kind: "rejected";
      error: CommerceInvalidTransition<"preparation_ticket">;
    }>;

export function planOrderTicketCancellation(
  database: CommerceDatabase,
  merchantId: string,
  orderId: string,
  cancelledAt: string,
  completed: "refuse" | "keep" = "refuse",
): TicketCancellationPlan {
  const tickets: CommercePreparationTicketV1[] = [];
  for (const ticket of readFoodServiceResources(database, merchantId)
    .preparationTickets) {
    if (ticket.orderId !== orderId) continue;
    if (completed === "keep" && ticket.lifecycle.state === "completed")
      continue;
    const cancel = commerceTransition(
      "preparation_ticket",
      ticket.lifecycle,
      "cancel",
    );
    if (!cancel.allowed) return { kind: "rejected", error: cancel.refusal };
    const revision = ticket.revision + 1;
    tickets.push(
      parsePreparationTicket({
        ...ticket,
        provenance: { ...ticket.provenance, revision },
        revision,
        lifecycle: { state: cancel.to, cancelledAt },
      }),
    );
  }
  return { kind: "planned", tickets };
}

export function cancelledTicketObservation(
  ticket: CommercePreparationTicketV1,
): CommerceAggregateObservationV1 {
  return foodServiceObservation({
    kind: "preparation_ticket",
    resource: ticket,
  });
}

export function writeCancelledTicket(
  database: CommerceDatabase,
  merchantId: string,
  ticket: CommercePreparationTicketV1,
): void {
  writeFoodServiceResource(
    database,
    merchantId,
    { kind: "preparation_ticket", resource: ticket },
    projectFoodServiceEntity,
  );
}
