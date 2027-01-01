import {
  pageMayBeHeard,
  sharedChatMayCarry,
  SHOP_HEARER_ROLE,
  type ConversationId,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import {
  steeringEntryId,
  steeringInputId,
} from "@kiji-kinetics/agent/actors/harness-steering";
import type { SessionActor } from "@kiji-kinetics/agent/actors/session/session-actor";
import {
  FlowLabel,
  policyAllowsAudiences,
  type FlowBinding,
  type FlowSource,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import type { TurnDestination } from "@kiji-kinetics/agent/context/assembly/index";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { parseSessionId, type OrganisationId } from "@kiji-kinetics/kernel/ids";

import { turnOfCaseEntry } from "../actors/case-direct-processing";
import { eventWakeKind } from "../actors/case/event-wake";
import { conversationTimeline, type Conversation } from "./conversation";
import { conversationOrigin } from "./origin";
import type { ChatInputPart } from "./timeline";

const OPEN_POLICY_LIMIT = 8;

type Policy = FlowLabel["policies"][number];

export type AnswerOfChat = Readonly<{
  organisationId: OrganisationId;
  binding: FlowBinding;
  conversation: Conversation;
  session: Pick<SessionActor, "readSessionObservedSources">;
}>;

export async function chatAnswerHeardBy(
  db: OrganisationDatabase,
  { organisationId, binding, conversation, session }: AnswerOfChat,
): Promise<VoiceHearers> {
  const { policies } = binding.flowLabel;
  const openProject = await readOpenProject(db, organisationId);
  const open = policies.filter((policy) => isOpen(policy, openProject));
  const sessionId = parseSessionId(binding.sessionId);
  if (
    !sessionId.ok ||
    open.length > OPEN_POLICY_LIMIT ||
    !policies.every(
      (policy) => open.includes(policy) || isOwnText(policy, conversation.id),
    ) ||
    !startedOnOpenPage(conversation)
  )
    return "person";
  const observed = await session.readSessionObservedSources({
    requestingOrganisationId: organisationId,
    sessionId: sessionId.value,
  });
  if (observed === null) return "person";
  const [openLabels, openMessages] = await Promise.all([
    digestsOfLabelsWith(open),
    entriesOfOpenMessages(conversation),
  ]);
  return observed.every(
    ({ source, flowLabelDigest }) =>
      openLabels.has(flowLabelDigest) ||
      (source.kind === "case_entry" && openMessages.has(source.entryId)) ||
      isOpenPartOf(conversation, binding.sessionId, source),
  )
    ? "shop"
    : "person";
}

export function audienceOfShopSpeaker(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  readers: TurnDestination,
): TurnDestination {
  let project: Promise<string | null> | null = null;
  return async (label) => {
    project ??= readOpenProject(db, organisationId);
    const openProject = await project;
    return label.policies.every((policy) => isOpen(policy, openProject))
      ? readers(label)
      : "deny";
  };
}

function isOpen(policy: Policy, openProject: string | null): boolean {
  return staffMayRead(policy) || isOfProject(policy, openProject);
}

function staffMayRead(policy: Policy): boolean {
  return policyAllowsAudiences(policy, [
    { kind: "organisation_role", role: SHOP_HEARER_ROLE },
  ]);
}

function isOfProject(policy: Policy, projectId: string | null): boolean {
  return policy.readers.every(
    (reader) => reader.kind === "project" && reader.projectId === projectId,
  );
}

function isOwnText(policy: Policy, conversationId: ConversationId): boolean {
  const [reader] = policy.readers;
  return (
    policy.owner.kind === "organisation" &&
    policy.level === undefined &&
    policy.readers.length === 1 &&
    (reader?.kind === "person" ||
      (reader?.kind === "chat_conversation" &&
        reader.conversationId === conversationId))
  );
}

function startedOnOpenPage(conversation: Conversation): boolean {
  const origin = conversationOrigin(conversation);
  return (
    origin === null || origin.record === null || sharedChatMayCarry(origin.page)
  );
}

function isOpenPartOf(
  conversation: Conversation,
  sessionId: string,
  source: FlowSource,
): boolean {
  switch (source.kind) {
    case "chat_conversation":
      return (
        source.conversationId === conversation.id &&
        requestMayBeHeard(conversation, sessionId)
      );
    case "case_entry": {
      const turn = turnOfCaseEntry(source.entryId);
      if (turn === null) return false;
      switch (turn.part) {
        case "asked":
          return requestMayBeHeard(conversation, turn.sessionId);
        case "answered":
          return answerWasForTheShop(conversation, turn.sessionId);
      }
    }
    default:
      return false;
  }
}

function requestMayBeHeard(
  conversation: Conversation,
  sessionId: string,
): boolean {
  const requestId =
    requestOfSession(conversation, sessionId) ??
    requestStoppedIn(conversation, sessionId);
  if (requestId === null || eventWakeKind(requestId) !== null) return false;
  const asked = conversationTimeline(conversation).flatMap((event) =>
    event.kind === "user" && event.requestId === requestId ? [event] : [],
  );
  return (
    asked.length > 0 && asked.every(({ parts }) => parts.every(partMayBeHeard))
  );
}

async function entriesOfOpenMessages(
  conversation: Conversation,
): Promise<ReadonlySet<string>> {
  const open = conversationTimeline(conversation).flatMap((event) =>
    event.kind === "user" && event.parts.every(partMayBeHeard)
      ? [event.eventId]
      : [],
  );
  return new Set(
    await Promise.all(
      open.map(async (id) => steeringEntryId(await steeringInputId(id))),
    ),
  );
}

function answerWasForTheShop(
  conversation: Conversation,
  sessionId: string,
): boolean {
  const requestId = requestOfSession(conversation, sessionId);
  const answers = conversationTimeline(conversation).flatMap((event) =>
    event.kind === "assistant" && event.requestId === requestId ? [event] : [],
  );
  return (
    answers.length > 0 && answers.every(({ heardBy }) => heardBy === "shop")
  );
}

function requestOfSession(
  { work, historyBindings }: Conversation,
  sessionId: string,
): string | null {
  if (work.stream != null && work.stream.sessionId === sessionId)
    return work.requestId;
  return (
    historyBindings.find((binding) => binding.sessionId === sessionId)
      ?.requestId ?? null
  );
}

function requestStoppedIn(
  conversation: Conversation,
  sessionId: string,
): string | null {
  const stop = conversationTimeline(conversation).find(
    (event) =>
      (event.kind === "run_cancelled" || event.kind === "run_failed") &&
      event.sessionId === sessionId,
  );
  return stop?.requestId ?? null;
}

function partMayBeHeard(part: ChatInputPart): boolean {
  switch (part.kind) {
    case "attachment":
      return false;
    case "surface_observation":
      return pageMayBeHeard(part.observation);
    default:
      return true;
  }
}

async function readOpenProject(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT d.project_id AS projectId
       FROM organisation_default_project d
       JOIN project p ON p.organisation_id = d.organisation_id
         AND p.project_id = d.project_id AND p.access_kind = 'shared'
       WHERE d.organisation_id = ?`,
    )
    .bind(organisationId)
    .first<{ projectId: string }>();
  return row?.projectId ?? null;
}

async function digestsOfLabelsWith(
  policies: readonly Policy[],
): Promise<ReadonlySet<string>> {
  const digests = new Set<string>();
  for (let chosen = 0; chosen < 2 ** policies.length; chosen += 1) {
    const part = policies.filter((_, index) => (chosen >> index) & 1);
    for (const writer of [undefined, "outside"] as const) {
      const label = await FlowLabel.create(part, writer);
      if (label.ok) digests.add(label.value.digest);
    }
  }
  return digests;
}
