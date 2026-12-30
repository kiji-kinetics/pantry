import { accessRead, accessReasonRead } from "./access";
import { agentRead, agentsRead } from "./agents";
import { membersRead } from "./members";
import { aiBudgetRead, organisationRead } from "./organisation";
import { preferencesRead, supportReferenceRead } from "./person";

export const ORGANISATION_READS = [
  organisationRead,
  membersRead,
  accessRead,
  accessReasonRead,
  aiBudgetRead,
  agentsRead,
  agentRead,
  preferencesRead,
  supportReferenceRead,
] as const;
