import type { MailInboxWork } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { CaseId, OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { CaseResult } from "@kiji-kinetics/conversation/actors/case/types";
import type { CaseEmailProposal } from "./email-proposals";

export interface CaseInboxRpc {
  acceptEmailProposal(
    raw: unknown,
  ): Promise<CaseResult<{ readonly kind: "accepted" | "duplicate" }>>;
  transitionEmailProposal(
    raw: unknown,
  ): Promise<CaseResult<{ readonly kind: "transitioned" | "unchanged" }>>;
  readEmailProposals(): Promise<CaseResult<readonly CaseEmailProposal[]>>;
  readMailWork(
    input: Readonly<{
      organisationId: OrganisationId;
      caseId: CaseId;
      threadId: string;
    }>,
  ): Promise<CaseResult<Variant<MailInboxWork, "linked">>>;
}
