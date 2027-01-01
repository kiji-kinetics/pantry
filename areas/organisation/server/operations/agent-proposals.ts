import type { AgentOperationsSnapshot } from "@kiji-kinetics/agent/data/agent-operations";
import { longTextFacts } from "@kiji-kinetics/operations/draft-change";
import {
  defineOperation,
  refused,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import {
  agentChange,
  findAgent,
  isRefused,
  LABELS,
  named,
  type AgentPlan,
} from "./agent-change";
import { ONE_AGENT } from "./agents";

type ProposalInput = Readonly<{ proposalId: string }>;

type ProposalDecided = Readonly<{
  proposalId: string;
  agentId: string;
  version: number | null;
}>;

const PROPOSAL_LABELS = {
  reason: { en: "Reason of the agent", ja: "エージェントの理由" },
  text: { en: "Suggested text", ja: "提案された内容" },
} as const satisfies Readonly<Record<string, Words>>;

const PROPOSAL_STEP = {
  ...ONE_AGENT,
  input: Type.Object(
    { proposalId: RECORD_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      proposalId: RECORD_ID,
      agentId: RECORD_ID,
      version: orNull(Type.Integer({ minimum: 1 })),
    },
    { additionalProperties: false },
  ),
} as const;

function planProposal(
  shop: AgentOperationsSnapshot,
  proposalId: string,
  accept: boolean,
): AgentPlan<ProposalDecided> {
  const proposal = shop.configurationProposals.find(
    (one) => one.proposalId === proposalId,
  );
  if (proposal === undefined) return refused("proposal_not_found");
  if (proposal.status !== "open") return refused("proposal_decided");
  const { installationId, targetKind, targetId, expectedRevision } = proposal;
  const agent = findAgent(
    shop,
    targetKind === "agent_instructions" ? targetId : installationId,
  );
  if (isRefused(agent)) return agent;
  const { agentDefinitionId, displayName, currentRevision } = agent.row;
  const skill =
    targetKind === "skill_markdown"
      ? shop.skills.find(({ skillId }) => skillId === targetId)
      : null;
  if (skill === undefined) return refused("skill_not_found");
  const target =
    skill === null
      ? {
          fact: named(LABELS.agent, displayName),
          revision: currentRevision.revision,
          text: currentRevision.instructions,
        }
      : {
          fact: named(LABELS.skill, skill.title),
          revision: skill.currentRevision.revision,
          text: skill.currentRevision.markdownBody,
        };
  if (accept && target.revision !== expectedRevision)
    return refused("version_changed");
  return {
    kind: "change",
    command: {
      kind: accept
        ? "accept_configuration_proposal"
        : "dismiss_configuration_proposal",
      proposalId,
    },
    facts: [
      target.fact,
      named(PROPOSAL_LABELS.reason, proposal.rationale),
      ...longTextFacts(
        PROPOSAL_LABELS.text,
        target.text,
        proposal.proposedBody,
      ),
    ],
    outcome: () => ({
      proposalId,
      agentId: agentDefinitionId,
      version: accept ? expectedRevision + 1 : null,
    }),
  };
}

export const agentProposalAccept = defineOperation({
  ...PROPOSAL_STEP,
  id: "agent_proposal.accept",
  title: {
    en: "Accept a suggestion of an agent",
    ja: "エージェントの提案を受け入れる",
  },
  description:
    "Accept one change that an agent suggested to its own instructions or to a skill, and publish it as a new version. Give the proposalId from the proposals of agent_read. The suggestion gives no permission.",
  words: {
    en: "the agent wants to change its instructions, approve the suggestion, publish what the agent proposed",
    ja: "エージェントが指示の変更を提案した、提案を承認する、提案を公開する",
  },
  next: "New work uses the new version after agent_version_use.",
  say: {
    en: () => "The suggestion is accepted and published.",
    ja: () => "提案を受け入れて公開しました。",
  },
  ...agentChange((shop, { proposalId }: ProposalInput) =>
    planProposal(shop, proposalId, true),
  ),
});

export const agentProposalDismiss = defineOperation({
  ...PROPOSAL_STEP,
  id: "agent_proposal.dismiss",
  title: {
    en: "Dismiss a suggestion of an agent",
    ja: "エージェントの提案を却下する",
  },
  description:
    "Close one change that an agent suggested to its own instructions or to a skill. Nothing else changes. Give the proposalId from the proposals of agent_read.",
  words: {
    en: "refuse the suggestion of the agent, no to the new instructions, throw the proposal away",
    ja: "提案を断る、提案を見送る、新しい指示はいらない",
  },
  level: 2,
  say: {
    en: () => "The suggestion is dismissed.",
    ja: () => "提案を却下しました。",
  },
  ...agentChange((shop, { proposalId }: ProposalInput) =>
    planProposal(shop, proposalId, false),
  ),
});
