import type {
  PendingDecision,
  PendingDecisionList,
  PendingEmailReview,
  PendingGovernedAction,
  PendingHeldOutput,
  PendingOperation,
  PendingPermissionRequest,
} from "@kiji-kinetics/control-api";
import type { AuthorizedSharedScreen, MemberReader } from "./authorization";

export type PendingDecisionSources = Readonly<{
  governedActions(
    authorized: MemberReader,
  ): Promise<readonly PendingGovernedAction[] | null>;
  heldOutputs(authorized: MemberReader): Promise<readonly PendingHeldOutput[]>;
  permissionRequests(
    authorized: MemberReader,
  ): Promise<readonly PendingPermissionRequest[]>;
  emailReviews(
    authorized: MemberReader,
  ): Promise<readonly PendingEmailReview[]>;
  operations(
    authorized: MemberReader,
  ): Promise<readonly PendingOperation[]>;
  sharedScreen(
    authorized: MemberReader,
    screen: AuthorizedSharedScreen,
  ): Promise<PendingDecisionList>;
}>;

export async function listPendingDecisions(
  sources: PendingDecisionSources,
  authorized: MemberReader,
): Promise<PendingDecisionList | null> {
  const [actions, held, permissions, emails, operations] = await Promise.all([
    sources.governedActions(authorized),
    sources.heldOutputs(authorized),
    sources.permissionRequests(authorized),
    sources.emailReviews(authorized),
    sources.operations(authorized),
  ]);
  if (actions === null) return null;
  const decisions: PendingDecision[] = [
    ...actions,
    ...held,
    ...permissions,
    ...emails,
    ...operations,
  ];
  decisions.sort(newestFirst);
  return { decisions };
}

function newestFirst(left: PendingDecision, right: PendingDecision): number {
  return (
    decisionCreatedAt(right) - decisionCreatedAt(left) ||
    left.kind.localeCompare(right.kind) ||
    left.id.localeCompare(right.id)
  );
}

function decisionCreatedAt(decision: PendingDecision): number {
  switch (decision.kind) {
    case "governed_action":
    case "email_review":
    case "operation":
      return decision.createdAt;
    case "held_output":
    case "permission_request":
      return decision.summary.createdAt;
  }
}
