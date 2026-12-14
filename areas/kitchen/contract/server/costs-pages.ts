import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  OrganisationExecutionScope,
  OrganisationPlacementBindings,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * Tells the open Costs pages of an Organisation that another area saved a
 * value that they show, such as a price: each open page reads its costs
 * again. Call it once after the writes of a request. Kitchen gives the
 * implementation (`costsSheetChanged`), and the Worker registers it
 * (`worker-ports.ts`).
 */
export type CostsPagesChanged = (
  env: OrganisationPlacementBindings & Pick<Env, "ORGANISATION">,
  at: OrganisationExecutionScope | OrganisationId,
) => Promise<void>;

export const costsPagesChanged = definePort<CostsPagesChanged>(
  "costs_pages_changed",
);
