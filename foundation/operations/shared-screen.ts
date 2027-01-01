import {
  HIGHEST_SPOKEN_LEVEL,
  SHOP_HEARER_ROLE,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OperationDecision } from "./decisions";
import {
  decideRoleOf,
  type Operation,
  type OperationMember,
} from "./operation";

export function spokenYesOf(
  operation: Pick<Operation, "authority">,
  level: number,
): VoiceHearers | null {
  if (level <= HIGHEST_SPOKEN_LEVEL) return heardByOf(operation);
  return level === 3 && operation.authority.spokenYes === "on_personal_device"
    ? "person"
    : null;
}

export function heardByOf({
  authority: { readRole },
}: Pick<Operation, "authority">): VoiceHearers {
  return readRole !== "asker" && roleReaches(SHOP_HEARER_ROLE, readRole)
    ? "shop"
    : "person";
}

export function answersOnSharedScreen(
  operation: Pick<Operation, "authority" | "destination">,
  decision: Pick<OperationDecision, "level" | "askerPersonId">,
): boolean {
  return (
    decision.level <= HIGHEST_SPOKEN_LEVEL &&
    decision.askerPersonId === null &&
    operation.destination === null &&
    heardByOf(operation) === "shop" &&
    (roleReaches(SHOP_HEARER_ROLE, decideRoleOf(operation)) ||
      operation.authority.sharedScreen === "may_decide")
  );
}

export function decidingMember(
  operation: Pick<Operation, "authority" | "destination">,
  decision: Pick<OperationDecision, "level" | "askerPersonId">,
  member: OperationMember,
): OperationMember | null {
  const { screen } = member;
  if (screen === undefined) return member;
  if (!answersOnSharedScreen(operation, decision)) return null;
  return operation.authority.sharedScreen === "may_decide"
    ? { ...member, role: screen.pairedRole }
    : member;
}
