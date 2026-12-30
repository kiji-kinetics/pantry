import type {
  MemoryApplicability,
  MemoryCommandErrorCode,
  MemoryEvidence,
  MemoryView,
  EvalContent,
} from "@kiji-kinetics/control-api";
import type {
  TurnDestination,
  TurnMemoryReader,
} from "@kiji-kinetics/agent/context/assembly/index";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/information-flow/index";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { AuthorizedConversationScope } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { ShownMemoryRevision } from "./turn-memory";

export type MemoryAccessError = Readonly<{
  code: MemoryCommandErrorCode | "memory_evidence_unsupported";
}>;

export type RecordScope = Readonly<{
  env: Env;
  organisationId: OrganisationId;
  execution: OrganisationExecutionScope;
}>;

type TurnMemorySubjects = Readonly<{
  applicability: readonly MemoryApplicability[];
}>;

export type TurnMemoryReaderInput = Readonly<{
  env: Env;
  execution: OrganisationExecutionScope;
  organisationId: OrganisationId;
  subjects: TurnMemorySubjects;
  destinationMayReceive: TurnDestination;
  now: number;
}>;

export type EvalTurnMemoryReaderInput = TurnMemoryReaderInput &
  Readonly<{
    candidate: ShownMemoryRevision | null;
    onCandidateDecided?: (offered: boolean) => void;
  }>;

export type MemoryCorrectionProposal = Readonly<{
  env: Env;
  execution: OrganisationExecutionScope;
  organisationId: OrganisationId;
  agent: Readonly<{
    caseId: string;
    assignmentId: string;
    sessionId: string;
  }>;
  correction: Variant<MemoryEvidence, "proposal_correction">;
  turnLabel: FlowLabel;
  statement: string;
  applicability: MemoryApplicability;
  now: number;
}>;

export type MemoryCorrectionProposalResult = Result<
  Readonly<{
    kind: "proposed" | "already_proposed";
    memoryId: string;
    revision: number;
  }>,
  Readonly<{ code: "memory_evidence_unavailable" | "memory_unavailable" }>
>;

export type EvalCorrectionProposal = Readonly<{
  env: Env;
  execution: OrganisationExecutionScope;
  organisationId: OrganisationId;
  agent: Readonly<{
    caseId: string;
    assignmentId: string;
    sessionId: string;
  }>;
  correction: Variant<MemoryEvidence, "proposal_correction">;
  turnLabel: FlowLabel;
  title: string;
  scenario: EvalContent["scenarios"][number];
}>;

export type EvalCorrectionProposalResult = Result<
  Readonly<{
    kind: "proposed" | "already_proposed";
    evalId: string;
    revision: number;
  }>,
  Readonly<{ code: "eval_evidence_unavailable" | "eval_unavailable" }>
>;

type ReadMemoryViews = (
  env: Env,
  scope: AuthorizedConversationScope,
  execution?: OrganisationExecutionScope,
) => Promise<Result<readonly MemoryView[], MemoryAccessError>>;

type ReadShownMemoryStanding = (
  input: RecordScope &
    Readonly<{ revisions: readonly ShownMemoryRevision[]; now: number }>,
) => Promise<"in_force" | "changed" | "unavailable">;

type CreateTurnMemoryReader = (
  input: TurnMemoryReaderInput,
) => TurnMemoryReader;

export type CreateEvalTurnMemoryReader = (
  input: EvalTurnMemoryReaderInput,
) => TurnMemoryReader;

type ProposeMemoryFromCorrection = (
  input: MemoryCorrectionProposal,
) => Promise<MemoryCorrectionProposalResult>;

type ProposeEvalFromCorrection = (
  input: EvalCorrectionProposal,
) => Promise<EvalCorrectionProposalResult>;

export type MemoryService = Readonly<{
  readMemoryViews: ReadMemoryViews;
  readShownMemoryStanding: ReadShownMemoryStanding;
  createTurnMemoryReader: CreateTurnMemoryReader;
  proposeMemoryFromCorrection: ProposeMemoryFromCorrection;
  proposeEvalFromCorrection: ProposeEvalFromCorrection;
}>;

export type MemoryReadScope = Parameters<MemoryService["readMemoryViews"]>[1];

export const memoryService = definePort<MemoryService>("memory_service");
