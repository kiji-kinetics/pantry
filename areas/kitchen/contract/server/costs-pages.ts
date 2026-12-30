import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  OrganisationExecutionScope,
  OrganisationPlacementBindings,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type CostsPagesChanged = (
  env: OrganisationPlacementBindings & Pick<Env, "ORGANISATION">,
  at: OrganisationExecutionScope | OrganisationId,
) => Promise<void>;

export const costsPagesChanged = definePort<CostsPagesChanged>(
  "costs_pages_changed",
);
