import { sha256Hex } from "@kiji-kinetics/std";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import {
  OPERATOR_DRAFT_TTL_MS,
  type ProposalStaging,
  type ProposalTurn,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import {
  createOperatorConfigurationDraft,
  type OperatorConfigurationDraft,
} from "../../data/operator-configuration-draft";

export type ConfigurationDraftPorts = Readonly<{
  bindReference(rawCommand: unknown): Promise<unknown>;
  present(
    command: OperatorConfigurationDraft["command"],
  ): Readonly<{ actionLabel: string; summary: string }>;
  previewCode(commandDigest: string): string;
}>;

export async function stageConfigurationDraft(
  input: ProposalTurn,
  ports: ConfigurationDraftPorts,
  staging: Pick<
    ProposalStaging,
    "caseId" | "actorPersonId" | "actorUserId" | "now"
  >,
  rawCommandInput: unknown,
  extra: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  await requireSessionExecution(input.execution, input.lease);
  const rawCommand = await ports.bindReference(rawCommandInput);
  const digest = await sha256Hex(JSON.stringify(rawCommand));
  const draftId = `draft_agent_${input.assignment.assignmentId}_${digest.slice(0, 16)}_${staging.now.toString(36)}`;
  const created = await createOperatorConfigurationDraft({
    scope: input.execution.scope,
    authorizeCommit: requireSessionExecution.bind(
      null,
      input.execution,
      input.lease,
    ),
    draftId,
    caseId: staging.caseId,
    actorUserId: staging.actorUserId,
    actorPersonId: staging.actorPersonId,
    rawCommand,
    mutationId: `mutation_${draftId}`,
    now: staging.now,
    expiresAt: staging.now + OPERATOR_DRAFT_TTL_MS,
  });
  if (!created.ok) {
    throw new ToolRequestError(
      `No setup change was staged, and nothing changed (${created.error.code}). This tool stages only the commands that its description names. If no tool makes the change that the person asked for, say so, and name the page where the person makes it.`,
    );
  }
  await requireSessionExecution(input.execution, input.lease);
  const presented = ports.present(created.value.command);
  const confirmation =
    input.lease.requestAuthority.kind === "control"
      ? {
          confirmOn:
            "The person who asked confirms this on the card in this chat. Nothing has changed yet.",
        }
      : {
          confirmWith: `${presented.actionLabel} ${ports.previewCode(created.value.commandDigest)}`,
        };
  return {
    kind: "configuration_drafted",
    draftId: created.value.draftId,
    summary: presented.summary,
    ...confirmation,
    ...replacedCard(created.replaced, staging.actorUserId, ports),
    ...extra,
  };
}

function replacedCard(
  replaced: OperatorConfigurationDraft | null,
  actorUserId: string,
  ports: Pick<ConfigurationDraftPorts, "present">,
): Readonly<Record<string, unknown>> {
  if (replaced === null) return {};
  return {
    replaced: {
      draftId: replaced.draftId,
      ...(replaced.actorUserId === actorUserId
        ? { summary: ports.present(replaced.command).summary }
        : {}),
      note: "This card replaced the card that waited in this chat. That card is cancelled, and nobody can confirm it. A chat holds one card at a time. Tell the person. Stage the cancelled change again only after the person decides this card.",
    },
  };
}
