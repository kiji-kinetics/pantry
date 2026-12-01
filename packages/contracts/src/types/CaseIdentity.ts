import type { CaseId } from "./CaseId";
import type { OrganisationId } from "@kiji-kinetics/contract-schema";

export type CaseIdentity = { organisationId: OrganisationId; caseId: CaseId };
