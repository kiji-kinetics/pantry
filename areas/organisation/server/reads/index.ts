import { accessRead, accessReasonRead } from "./access";
import { agentRead, agentSkillRead, agentsRead } from "./agents";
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
  agentSkillRead,
  preferencesRead,
  supportReferenceRead,
] as const;
