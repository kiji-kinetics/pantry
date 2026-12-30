import { Type, type Static } from "typebox";

import { OpenObject } from "@kiji-kinetics/contract-schema";
import { resourceIdSchema } from "./identifiers.ts";
import { commerceTimestampSchema } from "./provenance.ts";

export const preparationTicketLifecycleSchema = Type.Union([
  OpenObject({
    state: Type.Literal("queued"),
    queuedAt: commerceTimestampSchema,
  }),
  OpenObject({
    state: Type.Literal("preparing"),
    startedAt: commerceTimestampSchema,
  }),
  OpenObject({
    state: Type.Literal("completed"),
    completedAt: commerceTimestampSchema,
    movementIds: Type.Array(resourceIdSchema),
  }),
  OpenObject({
    state: Type.Literal("cancelled"),
    cancelledAt: commerceTimestampSchema,
  }),
]);
export type PreparationTicketLifecycle = Static<
  typeof preparationTicketLifecycleSchema
>;
