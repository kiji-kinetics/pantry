import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { UserId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import type { Result } from "@kiji-kinetics/kernel/result";
import { parseOrganisationPlan, type OrganisationPlan } from "./plans";
import {
  organisationPlacementPredicate,
  type OrganisationExecutionScope,
} from "./organisation-execution-scope";
import {
  copyOrganisationRowToDirectory,
  prepareOrganisationPlanMove,
} from "./data/shared-rows/organisation-row";

type OrganisationPlanMove = Readonly<{
  plan: OrganisationPlan;
  changedAt: number | null;
}>;

export function parsePlanMove(raw: unknown): OrganisationPlan | null {
  if (!isRecord(raw) || Object.keys(raw).length !== 1) return null;
  return parseOrganisationPlan(raw.planId);
}

export async function moveOrganisationPlan(
  input: Readonly<{
    directory: GlobalDatabase;
    execution: OrganisationExecutionScope;
    plan: OrganisationPlan;
    userId: UserId;
    now: number;
  }>,
): Promise<
  Result<
    OrganisationPlanMove,
    Readonly<{
      code: "organisation_not_found" | "organisation_placement_conflict";
    }>
  >
> {
  const { execution } = input;
  await prepareOrganisationPlanMove(execution.database, {
    organisationId: execution.organisationId,
    planId: input.plan.id,
    userId: input.userId,
    now: input.now,
    guard: organisationPlacementPredicate(execution),
  }).run();
  await copyOrganisationRowToDirectory({
    directory: input.directory,
    db: execution.database,
    organisationId: execution.organisationId,
  });
  const row = await execution.database
    .withSession("first-primary")
    .prepare(
      "SELECT plan, plan_changed_at FROM organisation WHERE organisation_id = ? AND status = 'active'",
    )
    .bind(execution.organisationId)
    .first<{ plan: unknown; plan_changed_at: unknown }>();
  const plan = parseOrganisationPlan(row?.plan);
  if (row === null || plan === null)
    return { ok: false, error: { code: "organisation_not_found" } };
  if (plan.id !== input.plan.id)
    return { ok: false, error: { code: "organisation_placement_conflict" } };
  return {
    ok: true,
    value: {
      plan,
      changedAt:
        typeof row.plan_changed_at === "number" ? row.plan_changed_at : null,
    },
  };
}
