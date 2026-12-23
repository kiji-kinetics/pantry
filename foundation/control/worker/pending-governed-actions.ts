import type { PendingGovernedAction } from "@kiji-kinetics/control-api";
import {
  isCommerceLedgerAction,
  type ActionLedgerActivity,
} from "@kiji-kinetics/authority/actors/action-ledger";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { MemberReader } from "./authorization";

/** The most ledger entries that the list of what waits looks at. */
const ACTION_READ_LIMIT = 50;
/** The most ledger entries that one read of the ledger returns. */
export const ACTION_ACTIVITY_LIMIT = 100;

/**
 * The newest entries of the action ledger of an Organisation, in each state:
 * proposed, approved, applied, failed, rejected and expired. A ledger that
 * does not answer gives null, so a caller does not read "no entry" from it.
 */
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

/**
 * The ledger actions that wait for a person: the reader of the action ledger
 * for `listPendingDecisions`. The Operations page reads the same 50 newest
 * entries of the ledger. A commerce action shows as on the Operations page.
 * An entry of another kind has no read here. A ledger that does not answer
 * gives null, so the route answers 503 and not an empty list.
 */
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
