import type { ActionClass } from "./ActionClass";
import type { ApprovalAuthenticationBranch } from "./ApprovalAuthenticationBranch";
import type { ApprovalAuthenticationUnreadyReason } from "./ApprovalAuthenticationUnreadyReason";

export type ApprovalAuthenticationReadiness = {
  action_class: ActionClass;
  branch: ApprovalAuthenticationBranch;
  ready: boolean;
  reason: ApprovalAuthenticationUnreadyReason | null;
};
