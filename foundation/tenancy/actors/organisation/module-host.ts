import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "../../organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";

export type OrganisationModuleHost = Readonly<{
  ctx: DurableObjectState;
  env: Env;
  command<Outcome extends Result<unknown, { readonly code: string }>>(
    organisationId: OrganisationId,
    start: (scope: OrganisationExecutionScope) => Promise<Outcome>,
  ): Promise<
    | Outcome
    | Result<never, { readonly code: "organisation_placement_conflict" }>
  >;
  rearm(): Promise<number | null>;
}>;
