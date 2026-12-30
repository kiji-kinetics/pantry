import type {
  HarnessTurnLease,
  PageBrowserContext,
} from "@kiji-kinetics/contracts";
import type { EffectiveGrantSet } from "@kiji-kinetics/authority/authorization/access-grants/index";
import type {
  ToolRegistry,
  ToolServiceSet,
} from "@kiji-kinetics/agent-tools/catalog/tool-registry";
import type { SessionToolContext } from "../../agent-tools/context";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId, RequestId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { HarnessToolArgumentObserver } from "../embedded-harness";
import type { SlackThreadSideCase } from "./harness-source";
import type { SessionConversation } from "./conversation-port";
import type { StoredMessageAttachment } from "@kiji-kinetics/contracts";
import type { AgentSessionPersistence } from "../agent-session-schema";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type {
  HarnessPermissionRequest,
  HarnessPermissionRequestResult,
} from "@kiji-kinetics/agent-tools/catalog/permission";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/information-flow/index";
import type { Env } from "@kiji-kinetics/kernel/env";

export type TurnPageContext = PageBrowserContext;

export type TurnPageState = unknown;
export type PageEffectReceipt = unknown;

export type PageEffectSettlement =
  | Readonly<{ ok: true; kind: "accepted" | "duplicate" }>
  | Readonly<{
      ok: false;
      code:
        | "surface_effect_missing"
        | "surface_effect_conflict"
        | "surface_effect_receipt_invalid"
        | "surface_effect_organisation_mismatch"
        | "surface_effect_expired"
        | "surface_effect_authority_invalid";
    }>;

export interface SessionPageEffects {
  authorizedCommands(
    authority: HarnessTurnLease["requestAuthority"],
  ): readonly string[];
  normalizeState(
    raw: TurnPageState,
  ): Promise<Result<TurnPageState, { readonly code: string }>>;
  settle(
    input: Readonly<{
      db: OrganisationDatabase;
      storage: DurableObjectStorage;
      organisationId: OrganisationId;
      receipt: PageEffectReceipt;
    }>,
  ): Promise<PageEffectSettlement>;
  reconcile(
    input: Readonly<{
      db: OrganisationDatabase;
      storage: DurableObjectStorage;
    }>,
  ): Promise<void>;
  rebindRecovery(
    sql: SqlStorage,
    previous: HarnessTurnLease,
    next: HarnessTurnLease,
  ): void;
}

export interface ToolTurnContext extends SessionToolContext {
  readonly requestId: RequestId;
  readonly organisationId: OrganisationId;
  readonly sessionId: string;
  readonly turnPrompt: string;
  readonly browserContext: TurnPageContext;
  readonly effectiveGrantSet: EffectiveGrantSet;
  readonly attachments: readonly StoredMessageAttachment[];
}

export type MemoryProposalPort = (
  input: Readonly<{
    env: SessionToolContext["env"];
    execution: SessionToolContext["execution"]["scope"];
    organisationId: SessionToolContext["execution"]["scope"]["organisationId"];
    agent: Readonly<{
      caseId: string;
      assignmentId: string;
      sessionId: string;
    }>;
    instruction: Readonly<{
      kind: "operator_instruction";
      caseId: string;
      entryId: string;
      digest: string;
    }>;
    turnLabel: FlowLabel;
    memoryKind: "fact" | "preference";
    statement: string;
    now: number;
  }>,
) => Promise<
  Result<
    Readonly<{
      kind: "proposed" | "already_proposed";
      memoryId: string;
      revision: number;
    }>,
    Readonly<{
      code:
        | "memory_evidence_unavailable"
        | "memory_evidence_invalid"
        | "memory_invalid"
        | "memory_capacity_exceeded"
        | "memory_unavailable";
    }>
  >
>;

export type OwnToolServicesSession = Readonly<{
  persistence: AgentSessionPersistence;
  wiring: Pick<SessionToolWiring, "proposeMemory" | "slackThreadSideCase">;
  attachments: readonly StoredMessageAttachment[];
  links: readonly string[];
}>;

export interface SessionToolWiring {
  readonly registry: ToolRegistry;
  areaServices(turn: ToolTurnContext): ToolServiceSet;
  readonly slackThreadSideCase: SlackThreadSideCase;
  readonly conversation: SessionConversation;
  readonly proposeMemory: MemoryProposalPort;
  readonly pageEffects: SessionPageEffects;
  ownServices(
    turn: ToolTurnContext,
    session: OwnToolServicesSession,
  ): ToolServiceSet;
  settleEffect(
    context: Pick<
      SessionToolContext,
      "env" | "storage" | "execution" | "lease"
    >,
    effect: PreparedEffect,
  ): Promise<unknown>;
  mayRequestPermission(
    input: Readonly<{
      db: OrganisationDatabase;
      organisationId: string;
      authority: HarnessTurnLease["requestAuthority"];
      sessionId: string;
      turnId: string;
    }>,
  ): Promise<boolean>;
  requestPermission(
    input: Readonly<{
      env: Env;
      execution: SessionToolContext["execution"];
      lease: HarnessTurnLease;
      caseId: string;
    }>,
    request: HarnessPermissionRequest,
  ): Promise<HarnessPermissionRequestResult>;
  argumentObserver(turn: SessionToolContext): HarnessToolArgumentObserver;
}
