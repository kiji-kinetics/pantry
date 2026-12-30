import type { PendingGovernedAction } from "@kiji-kinetics/control-api";
import {
  isCommerceLedgerAction,
  type ActionLedgerActivity,
} from "@kiji-kinetics/authority/actors/action-ledger";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { MemberReader } from "./authorization";

const ACTION_READ_LIMIT = 50;
export const ACTION_ACTIVITY_LIMIT = 100;

export async function readGovernedActionActivity(
  env: Env,
  organisationId: OrganisationId,
  limit: number,
): Promise<readonly ActionLedgerActivity[] | null> {
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const activity = await organisation.readActionActivity({
      organisationId,
      resourceKey: null,
      limit,
    });
    return activity.ok ? activity.value : null;
  } catch {
    return null;
  }
}

export async function readPendingGovernedActions(
  env: Env,
  authorized: Pick<MemberReader, "organisationId">,
): Promise<readonly PendingGovernedAction[] | null> {
  const activity = await readGovernedActionActivity(
    env,
    authorized.organisationId,
    ACTION_READ_LIMIT,
  );
  if (activity === null) return null;
  const waiting: PendingGovernedAction[] = [];
  for (const item of activity) {
    if (item.state !== "proposed" && item.state !== "approval_requested")
      continue;
    if (!isCommerceLedgerAction(item.action)) continue;
    waiting.push({
      kind: "governed_action",
      id: item.action.nonce.value,
      host: item.action.host,
      verb: item.action.verb,
      resourceKey: item.action.resourceKey,
      caseId: String(item.caseId),
      state: item.state,
      createdAt: item.createdAt,
    });
  }
  return waiting;
}
