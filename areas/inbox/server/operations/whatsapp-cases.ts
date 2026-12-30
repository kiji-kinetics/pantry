import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type, type Static } from "typebox";
import {
  readWhatsAppCaseConversationWindowByCaseId,
  readWhatsAppPhoneNumberAccount,
  type WhatsAppCaseConversationWindow,
} from "../data/whatsapp";
import {
  whatsappConnector,
  type AgentMailboxConnectorHandle,
} from "../mail-inbox/agent-mailbox-connector";

/**
 * Who answers one WhatsApp conversation (INB-01, "A WhatsApp conversation"),
 * as operations (FND-12): a person takes it over, gives it back to the agent,
 * or closes it. The Inbox and the chat agent ask for the same step.
 *
 * No step here sends a message. The reply of a person keeps its own route.
 */

const CASE_ID = "^[A-Za-z0-9_:.-]{1,200}$";

const LABELS = {
  number: { en: "WhatsApp number", ja: "WhatsAppの番号" },
  answers: { en: "Who answers the customer", ja: "お客様に対応する担当" },
  conversation: { en: "Conversation", ja: "会話" },
  text: { en: "Its text in Kiji Pantry", ja: "Kiji Pantry内の本文" },
} as const satisfies Readonly<Record<string, Words>>;

const WORDS = {
  agent: { en: "the agent", ja: "エージェント" },
  you: { en: "you", ja: "あなた" },
  person: { en: "another person", ja: "ほかの担当者" },
  open: { en: "open", ja: "対応中" },
  closed: { en: "closed", ja: "終了" },
  kept: { en: "kept for up to 24 hours", ja: "最長24時間保存" },
  deleted: { en: "deleted", ja: "削除" },
} as const satisfies Readonly<Record<string, Words>>;

const REFUSALS = {
  whatsapp_case_missing: {
    status: 404,
    words: {
      en: "That WhatsApp conversation does not exist. Nothing changed.",
      ja: "そのWhatsAppの会話はありません。変更していません。",
    },
    agent:
      "Call inbox_conversations_read for the conversations. Do not guess a caseId.",
  },
  whatsapp_case_closed: {
    status: 409,
    words: {
      en: "That WhatsApp conversation is closed. Nothing changed.",
      ja: "そのWhatsAppの会話は終了しています。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
} as const;

type CaseRefusal = keyof typeof REFUSALS;

const authority = {
  capability: CAPABILITY_KEYS.inboxConversationHandle,
  role: "admin",
  readRole: "viewer",
} as const;

// An id: the input holds no text, and the card holds no word of a customer.
const content = {
  scope: "inbox:whatsapp-case",
  reaches: "organisation",
  readers: "asker",
} as const;

const caseInput = Type.Object(
  { caseId: Type.String({ pattern: CASE_ID }) },
  { additionalProperties: false },
);

const caseOutcome = Type.Object(
  {
    caseId: Type.String({ pattern: CASE_ID }),
    /** False: the conversation had this state already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type CaseOutcome = Readonly<{ caseId: string; changed: boolean }>;
type CaseInput = Static<typeof caseInput>;
type StepContext = OperationCardContext<Env>;

/** The conversation as the Inbox list holds it. Null: no such conversation. */
function caseOf(
  { scope }: StepContext,
  caseId: string,
): Promise<WhatsAppCaseConversationWindow | null> {
  return readWhatsAppCaseConversationWindowByCaseId({
    db: scope.database,
    organisationId: scope.organisationId,
    caseId,
  });
}

/** An open conversation, or the refusal of one that is gone or closed. */
async function openCase(
  context: StepContext,
  caseId: string,
): Promise<WhatsAppCaseConversationWindow | OperationRefused<CaseRefusal>> {
  const found = await caseOf(context, caseId);
  if (found === null) return refused("whatsapp_case_missing");
  return found.closedAt === null ? found : refused("whatsapp_case_closed");
}

function isRefusal(
  found: WhatsAppCaseConversationWindow | OperationRefused<CaseRefusal>,
): found is OperationRefused<CaseRefusal> {
  return "kind" in found;
}

/** The number of the shop is text of a person, so it is the value. */
async function numberFact(
  { scope }: StepContext,
  { integrationAccountId }: WhatsAppCaseConversationWindow,
): Promise<readonly OperationFact[]> {
  const account = await readWhatsAppPhoneNumberAccount({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
  });
  return account.ok
    ? [
        {
          label: LABELS.number,
          before: null,
          after: account.value.displayPhoneNumber,
          written: true,
        },
      ]
    : [];
}

/** Who answers now, in the words of the person who asks. */
function answersNow(
  { actor }: StepContext,
  { ownership }: WhatsAppCaseConversationWindow,
): Words {
  if (ownership.kind !== "human_owned") return WORDS.agent;
  return actor.kind === "person" && actor.member.userId === ownership.ownerId
    ? WORDS.you
    : WORDS.person;
}

/** The Connector of the number of one conversation. */
function connectorOf(
  { env, scope }: OperationContext<Env>,
  { integrationAccountId }: WhatsAppCaseConversationWindow,
): Promise<
  | Readonly<{ ok: true; value: AgentMailboxConnectorHandle }>
  | Readonly<{ ok: false }>
> {
  return whatsappConnector(env, scope.organisationId, integrationAccountId);
}

/**
 * The end of a step that the Connector refused. Each refusal comes before a
 * write: a conversation that is gone, or a number that is not at work.
 */
function refusedByConnector(
  code: string,
): OperationRefused<CaseRefusal> | Readonly<{ kind: "unavailable" }> {
  return code === "connector_whatsapp_case_missing"
    ? refused("whatsapp_case_missing")
    : { kind: "unavailable" };
}

/**
 * What a take over and a return share. Each one changes who answers the
 * customer, the person who asked decides it, and its card names who answers
 * before and after.
 */
function answersStep(after: Words) {
  return {
    input: caseInput,
    outcome: caseOutcome,
    refusals: REFUSALS,
    subject: ({ caseId }: CaseInput) => ({ type: "whatsapp_case", id: caseId }),
    authority,
    content,
    level: 2,
    repeat: "value",
    undo: { kind: "final" },
    readBack: "inbox_conversations_read",
    card: async (
      context: StepContext,
      { caseId }: CaseInput,
    ): Promise<OperationCard<CaseRefusal>> => {
      const found = await openCase(context, caseId);
      if (isRefusal(found)) return found;
      return {
        kind: "card",
        facts: [
          ...(await numberFact(context, found)),
          {
            label: LABELS.answers,
            before: answersNow(context, found),
            after,
          },
        ],
      };
    },
  } as const;
}

export const whatsappCaseTakeOver = defineOperation({
  id: "whatsapp_case.take_over",
  title: {
    en: "Take over a WhatsApp conversation",
    ja: "WhatsAppの会話を引き継ぐ",
  },
  description:
    "The person who asks takes one WhatsApp conversation over from the agent, as Take over does in the Inbox. Give the conversationId of a WhatsApp conversation of inbox_conversations_read as caseId. " +
    "The agent then writes no reply in this conversation, and a reply draft of the agent that waits is withdrawn. It sends nothing to the customer: the person writes the reply in the Inbox. " +
    "Only when an admin or the owner asks.",
  // A waiting reply draft of the agent is withdrawn, and no step gives it
  // back. The customer waits for the person from then on.
  ...answersStep(WORDS.you),
  say: {
    en: ({ changed }) =>
      changed
        ? "You answer this WhatsApp conversation now. The agent writes no reply in it."
        : "You answered this WhatsApp conversation already.",
    ja: ({ changed }) =>
      changed
        ? "このWhatsAppの会話はあなたが対応します。エージェントは返信しません。"
        : "このWhatsAppの会話はすでにあなたが対応しています。",
  },
  run: async (
    context: OperationContext<Env>,
    { caseId },
  ): Promise<OperationRun<CaseOutcome, CaseRefusal>> => {
    const found = await openCase(context, caseId);
    if (isRefusal(found)) return found;
    const person = context.actor.member.userId;
    if (
      found.ownership.kind === "human_owned" &&
      found.ownership.ownerId === person
    )
      return { kind: "done", outcome: { caseId, changed: false } };
    const connector = await connectorOf(context, found);
    if (!connector.ok) return { kind: "unavailable" };
    const taken = await connector.value.stub.takeOverWhatsAppCase({
      origin: { kind: "operator" },
      identity: connector.value.identity,
      caseId,
      operatorUserId: person,
      now: context.now,
    });
    return taken.ok
      ? { kind: "done", outcome: { caseId, changed: true } }
      : refusedByConnector(taken.error.code);
  },
});

export const whatsappCaseReturnToAgent = defineOperation({
  id: "whatsapp_case.return_to_agent",
  title: {
    en: "Return a WhatsApp conversation to the agent",
    ja: "WhatsAppの会話をエージェントに戻す",
  },
  description:
    "Give one WhatsApp conversation back to the agent of its number, as Return to agent does in the Inbox. Give the conversationId of a WhatsApp conversation of inbox_conversations_read as caseId. " +
    "The agent then answers the customer again, as the setting of the number says: its reply goes at once or waits for a person. " +
    "Only when an admin or the owner asks.",
  // The agent can then send a reply to the customer.
  ...answersStep(WORDS.agent),
  say: {
    en: ({ changed }) =>
      changed
        ? "The agent answers this WhatsApp conversation again."
        : "The agent answered this WhatsApp conversation already.",
    ja: ({ changed }) =>
      changed
        ? "このWhatsAppの会話はエージェントが対応します。"
        : "このWhatsAppの会話はすでにエージェントが対応しています。",
  },
  run: async (
    context: OperationContext<Env>,
    { caseId },
  ): Promise<OperationRun<CaseOutcome, CaseRefusal>> => {
    const found = await openCase(context, caseId);
    if (isRefusal(found)) return found;
    // A conversation in which the agent asked for a person is not at work.
    if (
      found.ownership.kind === "agent_active" &&
      found.handoffRequestedAt === null
    )
      return { kind: "done", outcome: { caseId, changed: false } };
    const connector = await connectorOf(context, found);
    if (!connector.ok) return { kind: "unavailable" };
    const returned = await connector.value.stub.returnWhatsAppCaseToAgent({
      identity: connector.value.identity,
      caseId,
      now: context.now,
    });
    return returned.ok
      ? { kind: "done", outcome: { caseId, changed: true } }
      : refusedByConnector(returned.error.code);
  },
});

export const whatsappCaseClose = defineOperation({
  id: "whatsapp_case.close",
  title: { en: "Close a WhatsApp conversation", ja: "WhatsAppの会話を終了" },
  description:
    "Close one WhatsApp conversation, as Close Case does in the Inbox. Give the conversationId of a WhatsApp conversation of inbox_conversations_read as caseId. " +
    "Kiji Pantry then deletes the text of the conversation, and nobody can reply in it. WhatsApp keeps the history, and a new message of the customer opens a new conversation. It sends nothing to the customer. " +
    "Only when an admin or the owner asks.",
  input: caseInput,
  outcome: caseOutcome,
  refusals: { whatsapp_case_missing: REFUSALS.whatsapp_case_missing },
  subject: ({ caseId }) => ({ type: "whatsapp_case", id: caseId }),
  authority,
  content,
  // The text of the conversation is deleted, and no step gives it back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "inbox_conversations_read",
  card: async (
    context: StepContext,
    { caseId },
  ): Promise<OperationCard<"whatsapp_case_missing">> => {
    const found = await caseOf(context, caseId);
    if (found === null) return refused("whatsapp_case_missing");
    const open = found.closedAt === null;
    return {
      kind: "card",
      facts: [
        ...(await numberFact(context, found)),
        {
          label: LABELS.conversation,
          before: open ? WORDS.open : WORDS.closed,
          after: WORDS.closed,
        },
        {
          label: LABELS.text,
          before: open ? WORDS.kept : WORDS.deleted,
          after: WORDS.deleted,
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The WhatsApp conversation is closed, and its text is deleted here."
        : "The WhatsApp conversation was closed already.",
    ja: ({ changed }) =>
      changed
        ? "WhatsAppの会話を終了し、本文を削除しました。"
        : "WhatsAppの会話はすでに終了しています。",
  },
  run: async (
    context: OperationContext<Env>,
    { caseId },
  ): Promise<OperationRun<CaseOutcome, "whatsapp_case_missing">> => {
    const found = await caseOf(context, caseId);
    if (found === null) return refused("whatsapp_case_missing");
    if (found.closedAt !== null)
      return { kind: "done", outcome: { caseId, changed: false } };
    const connector = await connectorOf(context, found);
    if (!connector.ok) return { kind: "unavailable" };
    const closed = await connector.value.stub.closeWhatsAppCase({
      identity: connector.value.identity,
      caseId,
      now: context.now,
    });
    if (closed.ok) return { kind: "done", outcome: { caseId, changed: true } };
    return closed.error.code === "connector_whatsapp_case_missing"
      ? refused("whatsapp_case_missing")
      : { kind: "unavailable" };
  },
});
