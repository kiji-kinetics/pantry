import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type PlanStop = Readonly<{
  stopPlan(
    input: Readonly<{
      env: Env;
      scope: OrganisationExecutionScope;
      now: number;
    }>,
  ): Promise<boolean>;
}>;

export const planStop = definePort<PlanStop>("planStop");
