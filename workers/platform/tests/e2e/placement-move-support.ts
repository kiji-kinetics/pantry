import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import {
  startActorRelocation,
  type ActorRelocationId,
} from "@kiji-kinetics/actor-runtime/actors/actor-relocation";
import { listPlacementActorRegistryEntries } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import type { ConnectorDO } from "../../src/actors/connector";
import { parseOrganisationPlacementMoveTarget } from "@kiji-kinetics/tenancy/data/organisation-placement";
import { fixtureDatabase } from "./organisation-database";
import { ORGANISATION_ID } from "./slack-journey-support";

export function moveTarget() {
  const target = parseOrganisationPlacementMoveTarget({
    kind: "affinity",
    placementCellId: "e2e",
    locationHint: "wnam",
  });
  if (!target.ok) throw new Error(target.error.code);
  return target.value;
}

export async function startMove(): Promise<ActorRelocationId> {
  const started = await startActorRelocation({
    env,
    organisationId: ORGANISATION_ID,
    target: moveTarget(),
    now: Date.now(),
  });
  if (!started.ok) throw new Error(JSON.stringify(started.error));
  return started.value.relocationId;
}

export async function exportedItemCount(relocationId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM state_object_relocation_item WHERE relocation_id = ? AND status <> 'pending'",
  )
    .bind(relocationId)
    .first<{ count: number }>();
  if (row === null) throw new Error("Missing relocation inventory");
  return row.count;
}

export async function placementEntries(epoch: number) {
  const result = await listPlacementActorRegistryEntries({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    placementEpoch: epoch,
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

export function readBarrier(
  connector: DurableObjectStub<ConnectorDO>,
): Promise<number> {
  return runInDurableObject(connector, readLocalBarrier);
}

function readLocalBarrier(_actor: unknown, state: DurableObjectState): number {
  return state.storage.sql
    .exec("SELECT 1 FROM state_object_cleanup_export_barrier")
    .toArray().length;
}
