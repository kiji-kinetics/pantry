import { HIGHEST_SPOKEN_LEVEL } from "@kiji-kinetics/control-api";
import {
  roleReaches,
  type ControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { OperationDecision } from "./decisions";
import {
  decideRoleOf,
  type Operation,
  type OperationMember,
} from "./operation";

const SCREEN_READER: ControlRole = "operator";

export function answersOnSharedScreen(
  operation: Pick<Operation, "authority" | "destination">,
  decision: Pick<OperationDecision, "level" | "askerPersonId">,
): boolean {
  const { readRole } = operation.authority;
  return (
    decision.level <= HIGHEST_SPOKEN_LEVEL &&
    decision.askerPersonId === null &&
    operation.destination === null &&
    readRole !== "asker" &&
    roleReaches(SCREEN_READER, readRole) &&
    (roleReaches(SCREEN_READER, decideRoleOf(operation)) ||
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
