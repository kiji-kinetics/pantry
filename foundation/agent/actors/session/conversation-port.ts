import type {
  AuthorityPartition,
  HarnessTurnLease,
  RequestAuthority,
} from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

import type {
  ChatForkHistory,
  InheritedChatHistory,
} from "../../chat/fork-history";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationAccess } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  CaseConversationSinkRefusal,
  FlowBinding,
} from "@kiji-kinetics/authority/policy/index";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

type SessionSideCaseAdmission = Readonly<{
  scope: OrganisationExecutionScope;
  storage: DurableObjectStorage;
  lease: HarnessTurnLease;
  authorizeCommit: () => void | Promise<void>;
  env: Env;
}>;

export interface SessionSideCase {
  readonly instruction: string;
  admit(input: SessionSideCaseAdmission): Promise<void>;
}

export type SessionSideCaseSource = (
  raw: Record<string, unknown>,
) => Promise<SessionSideCase>;

export interface SessionConversation {
  readInheritedHistory(
    env: Env,
    scope: OrganisationExecutionScope,
    caseId: string,
  ): Promise<InheritedChatHistory>;
  authorizeInheritedHistoryAccess(
    scope: OrganisationExecutionScope,
    inherited: InheritedChatHistory,
    authority: Variant<RequestAuthority, "control">,
  ): Promise<unknown>;
  admitForkInformationFlow(
    db: OrganisationDatabase,
    accountAccess: OrganisationAccess,
    storage: DurableObjectStorage,
    lease: HarnessTurnLease,
    history: ChatForkHistory,
    authorizeCommit: () => void | Promise<void>,
  ): Promise<void>;
  readSideCase(
    scope: OrganisationExecutionScope,
    caseId: string,
  ): Promise<SessionSideCase | null>;
  decideFlowDelivery(
    db: OrganisationDatabase,
    accountAccess: OrganisationAccess,
    binding: FlowBinding,
    authority: Variant<RequestAuthority, "control">,
  ): Promise<Readonly<{ kind: string }>>;
  ownsPrivateChatTurn(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    sessionId: string,
    turnId: string,
    userId: string,
  ): Promise<boolean>;
  decideStreamSink(
    authority: Readonly<{
      requestAuthority: RequestAuthority;
      authorityPartition: Pick<AuthorityPartition, "digest">;
    }>,
    binding: FlowBinding,
    channelId: string,
    env: Env,
  ): Promise<Result<unknown, CaseConversationSinkRefusal>>;
}
