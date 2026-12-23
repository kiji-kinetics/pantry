import { accessRead, accessReasonRead } from "./access";
import { agentRead, agentsRead } from "./agents";
import { membersRead } from "./members";
import { aiBudgetRead, organisationRead } from "./organisation";
import { preferencesRead, supportReferenceRead } from "./person";

/** The reads of the Settings pages (FND-12), in the order of the tool list. */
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
