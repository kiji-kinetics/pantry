import { caseCommercePart } from "@kiji-kinetics/area-commerce/server/case-proposals";
import type {
  CaseExecutionCaseRecords,
  CaseExecutionContentTarget,
  CaseExecutionStoredContent,
} from "@kiji-kinetics/agent/case-execution/records";
import {
  readCaseExecutionContent,
  readCaseExecutionRecords,
} from "@kiji-kinetics/area-brain/server/actors/case-execution-records";
import {
  acceptCaseEmailProposal,
  readCaseEmailProposals,
  readCaseMailWork,
  transitionCaseEmailProposal,
} from "@kiji-kinetics/area-inbox/server/actors/case-inbox/email-proposals";
import { caseInboxPart } from "@kiji-kinetics/area-inbox/server/actors/case-inbox/part";
import type { CaseInboxRpc } from "@kiji-kinetics/area-inbox/server/actors/case-inbox/rpc";
import { ACTOR_MACHINES } from "./actor-machines";
import { CaseActor } from "@kiji-kinetics/conversation/actors/case/case-actor";
import type { CaseParts } from "@kiji-kinetics/conversation/actors/case/parts";

const CASE_PARTS: CaseParts = {
  commerce: caseCommercePart,
  inbox: caseInboxPart,
  portalChat: {
    // The chat application loads on the first resume, as it did before the
    // part, so the Worker start does not load the chat run.
    async resumeExecution(env, scope, execution, caseActor) {
      const { resumeConversationExecution } = await import(
        "@kiji-kinetics/surface-portal/server/chat/application"
      );
      return resumeConversationExecution(env, scope, execution, caseActor);
    },
  },
  approvalFollowUp: {
    // A Case with a Slack thread answers there; any other Case of an agent
    // proposal belongs to a Portal chat. Each surface loads on first use.
    async start(env, scope, followUp) {
      if (followUp.connectorId !== null) {
        const { startSlackApprovalFollowUp } = await import(
          "@kiji-kinetics/surface-slack/server/approval-outcome"
        );
        return startSlackApprovalFollowUp(env, scope, {
          connectorId: followUp.connectorId,
          followUpId: followUp.followUpId,
          text: followUp.text,
        });
      }
      const { startConversationApprovalFollowUp } = await import(
        "@kiji-kinetics/surface-portal/server/chat/approval-outcome"
      );
      return startConversationApprovalFollowUp(env, scope, followUp);
    },
  },
};

/**
 * The Case Durable Object class of the Worker. It keeps the deployed class
 * name and the RPC method names. The Case actor holds the logic and names no
 * product area and no surface. This class gives it the parts of the areas,
 * and it registers the modules of the areas: each RPC method of a module
 * calls one function of that module.
 */
export class CaseDO extends CaseActor implements CaseInboxRpc {
  protected areaParts(): CaseParts {
    return CASE_PARTS;
  }

  protected actorMachines() {
    return ACTOR_MACHINES;
  }

  // The email reply proposals and the mail work (`actors/case-inbox/`).

  async acceptEmailProposal(raw: unknown) {
    return acceptCaseEmailProposal(this.ctx.storage, raw);
  }

  async transitionEmailProposal(raw: unknown) {
    return transitionCaseEmailProposal(this.ctx.storage, raw);
  }

  async readEmailProposals() {
    return readCaseEmailProposals(this.ctx.storage);
  }

  async readMailWork(input: Parameters<CaseInboxRpc["readMailWork"]>[0]) {
    return readCaseMailWork(this.ctx.storage, input);
  }

  // The execution records of Brain (`actors/case-execution-records.ts`).

  /**
   * The execution records of this Case with their stored labels, for the
   * execution projection. The caller decides what its reader may see.
   */
  async readExecutionRecords(): Promise<CaseExecutionCaseRecords | null> {
    return this.discarded
      ? null
      : readCaseExecutionRecords(this.ctx.storage.sql);
  }

  /** The stored content of one record. The caller has authorized the read. */
  async readExecutionContent(
    target: CaseExecutionContentTarget,
  ): Promise<readonly CaseExecutionStoredContent[] | null> {
    return this.discarded
      ? null
      : readCaseExecutionContent(this.ctx.storage.sql, target);
  }
}

declare module "@kiji-kinetics/kernel/env" {
  interface Env {
    CASE: DurableObjectNamespace<CaseDO>;
  }
}
