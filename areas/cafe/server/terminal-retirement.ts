import { resolveCommerceMerchant } from "@kiji-kinetics/area-commerce-contract/server/square-link";
import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { TerminalAssignment } from "@kiji-kinetics/commerce-contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

import { counterSaleRecordsCollection } from "./counter-register";
import {
  readActiveTerminalAssignment,
  retireTerminalAssignment,
} from "./data/terminal-assignment-store";

type CounterRetirementError = Readonly<{
  code:
    | "terminal_assignment_not_found"
    | "terminal_assignment_corrupt"
    | "terminal_assignment_conflict"
    | CounterCollectionRefusal;
}>;

type CounterCollectionRefusal =
  "terminal_collection_unresolved" | "terminal_collection_unverifiable";

type CounterScope = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  organisationId: OrganisationId;
  pantryLocationId: string;
}>;

export async function counterCollectionRefusal(
  input: CounterScope,
  assignment: TerminalAssignment,
): Promise<CounterCollectionRefusal | null> {
  const target = assignment.target;
  if (target.kind !== "lan_gateway_device") return null;
  const state = await gatewayCollectionState(
    input,
    target.gatewayId,
    target.deviceSourceKey,
  );
  return state === "resolved" ? null : state;
}

export async function retireCounterTerminal(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    organisationId: OrganisationId;
    pantryLocationId: string;
    now: number;
  }>,
): Promise<Result<null, CounterRetirementError>> {
  const db = input.scope.database;
  const assignment = await readActiveTerminalAssignment(
    db,
    input.organisationId,
    input.pantryLocationId,
  );
  if (!assignment.ok)
    return {
      ok: false,
      error: {
        code:
          assignment.error.code === "terminal_assignment_corrupt"
            ? "terminal_assignment_corrupt"
            : "terminal_assignment_not_found",
      },
    };
  const refusal = await counterCollectionRefusal(input, assignment.value);
  if (refusal !== null) return { ok: false, error: { code: refusal } };
  const retired = await retireTerminalAssignment({
    db,
    organisationId: input.organisationId,
    assignmentId: assignment.value.assignmentId,
    revision: assignment.value.revision,
    reason: "revoked",
    now: input.now,
  });
  return retired
    ? { ok: true, value: null }
    : { ok: false, error: { code: "terminal_assignment_conflict" } };
}

async function gatewayCollectionState(
  input: CounterScope,
  gatewayId: string,
  sourceKey: string,
): Promise<"resolved" | CounterCollectionRefusal> {
  const fleet = deviceFleetStub(input.env, input.scope, input.pantryLocationId);
  if (fleet === null) return "terminal_collection_unverifiable";
  const record = await fleet.readTerminalCollection(gatewayId, sourceKey);
  if (record === null) return "resolved";
  if (record.state === "collecting" || record.state === "result_unknown")
    return "terminal_collection_unresolved";
  const merchant = await resolveCommerceMerchant(
    input.env,
    input.scope,
    input.organisationId,
  );
  if (merchant === null) return "terminal_collection_unverifiable";
  const sale = await merchant.client.readCounterSale(
    merchant.merchantId,
    record.checkoutId,
  );
  if (!sale.ok)
    return sale.error.kind === "http" && sale.error.status === 404
      ? "resolved"
      : "terminal_collection_unverifiable";
  return counterSaleRecordsCollection(sale.value, {
    state: record.state,
    paymentAttemptId: record.paymentAttemptId,
  })
    ? "resolved"
    : "terminal_collection_unresolved";
}
