import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationPlacement } from "@kiji-kinetics/tenancy/placement";
import type { PlacedActor } from "./lifecycle/placed-actor";

export type PlacedActorRpc = Rpc.DurableObjectBranded &
  Pick<
    PlacedActor<unknown>,
    | "activate"
    | "inspectRelocationReadiness"
    | "exportPlacementState"
    | "importPlacementState"
    | "eraseUnregisteredState"
    | "eraseInactivePlacementState"
  >;

export function actorStub<TActor extends Rpc.DurableObjectBranded | undefined>(
  namespace: DurableObjectNamespace<TActor>,
  physicalObjectName: string,
  placement: OrganisationPlacement,
): DurableObjectStub<TActor> {
  const placedNamespace =
    placement.kind === "residency"
      ? namespace.jurisdiction(placement.residencyJurisdiction)
      : namespace;
  return placedNamespace.get(placedNamespace.idFromName(physicalObjectName), {
    locationHint: placement.locationHint,
  });
}

export type OrganisationActorStub = ReturnType<Env["ORGANISATION"]["get"]>;
export type SessionActorStub = ReturnType<Env["SESSION"]["get"]>;
export type CaseActorStub = ReturnType<Env["CASE"]["get"]>;
export type ConnectorActorStub = ReturnType<Env["CONNECTOR"]["get"]>;
