import { assertNever } from "@kiji-kinetics/std";

import { readLiveTurnChat } from "./turn-chat";
import { readSessionTurnFlowBinding } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import type {
  HarnessMemoryProposalRequest,
  HarnessMemoryProposalResult,
} from "@kiji-kinetics/agent-tools/catalog/types";
import {
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { turnMayProposeMemory } from "@kiji-kinetics/agent/actors/session/turn-tool-offers";
import type { MemoryProposalPort } from "@kiji-kinetics/agent/actors/session/tool-wiring";


export async function proposeMemoryForHarness(
  proposeMemoryFromInstruction: MemoryProposalPort,
  input: SessionToolContext,
  request: HarnessMemoryProposalRequest,
): Promise<HarnessMemoryProposalResult> {
  await requireSessionExecution(input.execution, input.lease);
  const authority = input.lease.requestAuthority;
  if (authority.kind !== "control" || !turnMayProposeMemory(authority))
    throw new Error("memory proposal authority unavailable");
  const scope = input.execution.scope;
  const turnId = String(input.lease.turn.turnId);
  const chat = await readLiveTurnChat(
    input,
    authority,
    "memory proposal authority has changed",
  );
  if (chat === null)
    return notProposed(
      "This turn did not start from a message in a Portal chat.",
    );
  const entryId = `trigger:${turnId.slice("turn_".length)}`;
  const entry = input.assignment.context.entries.find(
    (candidate) => candidate.entryId === entryId,
  );
  if (entry === undefined)
    return notProposed("The message of this turn is not available to cite.");
  const informationFlow = await readSessionTurnFlowBinding(input.storage.sql, {
    organisationId: String(scope.organisationId),
    sessionId: String(input.assignment.sessionId),
    turnId,
  });
  if (
    !informationFlow.ok ||
    informationFlow.value === null ||
    informationFlow.value.authorityPartitionDigest !==
      input.lease.authorityPartitionDigest
  )
    throw new Error("memory proposal information-flow binding unavailable");
  await requireSessionExecution(input.execution, input.lease);
  const proposed = await proposeMemoryFromInstruction({
    env: input.env,
    execution: scope,
    organisationId: scope.organisationId,
    agent: {
      caseId: String(input.assignment.caseId),
      assignmentId: String(input.assignment.assignmentId),
      sessionId: String(input.assignment.sessionId),
    },
    instruction: {
      kind: "operator_instruction",
      caseId: String(input.assignment.caseId),
      entryId,
      digest: entry.digest,
    },
    turnLabel: informationFlow.value.binding.flowLabel,
    memoryKind: request.memoryKind,
    statement: request.statement,
    now: Date.now(),
  });
  if (proposed.ok)
    return {
      kind: "memory_proposed",
      state: "waiting_for_review",
      detail:
        "The memory waits for a person's review in Brain. It is not in use until someone accepts it.",
    };
  switch (proposed.error.code) {
    case "memory_evidence_unavailable":
    case "memory_evidence_invalid":
      return notProposed("The message of this turn cannot support a memory.");
    case "memory_invalid":
      return notProposed(
        "The statement is not valid. Use one or two plain sentences.",
      );
    case "memory_capacity_exceeded":
      return notProposed(
        "The organisation holds the maximum number of memories.",
      );
    case "memory_unavailable":
      throw new Error("memory proposal unavailable");
    default:
      return assertNever(proposed.error.code);
  }
}

function notProposed(reason: string): HarnessMemoryProposalResult {
  return { kind: "memory_not_proposed", reason };
}
