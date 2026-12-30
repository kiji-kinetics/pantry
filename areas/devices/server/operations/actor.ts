import type { DeviceActorRef } from "@kiji-kinetics/area-devices-contract/server/device-commands";
import type { PersonActor } from "@kiji-kinetics/operations/operation";

export function deviceActor(actor: PersonActor): DeviceActorRef {
  return {
    kind: actor.through === "agent" ? "agent" : "person",
    id: actor.member.userId,
  };
}
