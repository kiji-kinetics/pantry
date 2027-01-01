import { Type, type Static } from "typebox";
import { NonNegativeInteger, textLimit } from "@kiji-kinetics/contract-schema";
import { Value } from "typebox/value";

const strict = { additionalProperties: false } as const;
const timestamp = NonNegativeInteger;

const INBOX_PREVIEW_MAX = 200;

const whatsappConversationStateSchema = Type.Union([
  Type.Literal("reply_waiting"),
  Type.Literal("handoff_requested"),
  Type.Literal("no_reply_yet"),
  Type.Literal("send_uncertain"),
  Type.Literal("agent_handled"),
  Type.Literal("person_replied"),
  Type.Literal("closed"),
]);
export type WhatsAppConversationState = Static<
  typeof whatsappConversationStateSchema
>;

export type InboxTab = "needs" | "agent" | "handled";

export function whatsappConversationTab(
  state: WhatsAppConversationState,
): InboxTab {
  switch (state) {
    case "reply_waiting":
    case "handoff_requested":
    case "no_reply_yet":
    case "send_uncertain":
      return "needs";
    case "agent_handled":
      return "agent";
    case "person_replied":
    case "closed":
      return "handled";
  }
}

export function whatsappConversationState(
  input: Readonly<{
    closed: boolean;
    ownership: "agent_active" | "human_owned";
    handoffRequested: boolean;
    proposalLifecycle: string | null;
    lastDirection: "inbound" | "outbound" | null;
    agentWorks: boolean;
    agentMode: WhatsAppAgentMode;
  }>,
): WhatsAppConversationState {
  if (input.closed) return "closed";
  if (input.proposalLifecycle === "send_indeterminate") return "send_uncertain";
  if (
    input.proposalLifecycle === "awaiting_approval" ||
    input.proposalLifecycle === "approved"
  )
    return "reply_waiting";
  if (input.handoffRequested) return "handoff_requested";
  if (input.ownership === "human_owned")
    return input.lastDirection === "outbound"
      ? "person_replied"
      : "no_reply_yet";
  if (
    input.lastDirection === "inbound" &&
    (input.agentMode !== "answer" || !input.agentWorks)
  )
    return "no_reply_yet";
  return "agent_handled";
}

const inboxWhatsAppConversationSchema = Type.Object(
  {
    integrationAccountId: Type.String({ minLength: 1 }),
    caseId: Type.String({ minLength: 1 }),
    customerWaId: Type.String({ minLength: 1 }),
    proposalId: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
    preview: Type.Union([
      textLimit(Type.String({ maxLength: INBOX_PREVIEW_MAX })),
      Type.Null(),
    ]),
    ownership: Type.Union([
      Type.Literal("agent_active"),
      Type.Literal("human_owned"),
    ]),
    state: whatsappConversationStateSchema,
    waitingSince: timestamp,
    serviceWindowExpiresAt: timestamp,
  },
  strict,
);
export type InboxWhatsAppConversation = Static<
  typeof inboxWhatsAppConversationSchema
>;

const NO_REPLY =
  /(?:^|[._+-])(?:no[._-]?reply|do[._-]?not[._-]?reply|mailer[._-]?daemon)(?:[._+-]|$)/iu;

export function takesNoReplies(address: string): boolean {
  const local = address.split("@")[0] ?? "";
  return NO_REPLY.test(local);
}

const inboxUnansweredThreadSchema = Type.Object(
  {
    integrationAccountId: Type.String({ minLength: 1 }),
    threadId: Type.String({ minLength: 1 }),
    senderName: Type.String(),
    subject: Type.String(),
    receivedAt: timestamp,
  },
  strict,
);
export type InboxUnansweredThread = Static<typeof inboxUnansweredThreadSchema>;

const inboxConversationsSchema = Type.Object(
  {
    ok: Type.Literal(true),
    email: Type.Union([
      Type.Object(
        {
          kind: Type.Literal("read"),
          reviews: Type.Array(Type.Unknown()),
          unanswered: Type.Array(inboxUnansweredThreadSchema),
        },
        strict,
      ),
      Type.Object({ kind: Type.Literal("failed") }, strict),
    ]),
    whatsapp: Type.Union([
      Type.Object({ kind: Type.Literal("none") }, strict),
      Type.Object(
        {
          kind: Type.Literal("read"),
          conversations: Type.Array(inboxWhatsAppConversationSchema),
          truncated: Type.Boolean(),
          refused: Type.Unknown(),
        },
        strict,
      ),
      Type.Object({ kind: Type.Literal("failed") }, strict),
    ]),
  },
  strict,
);
export type InboxConversations = Static<typeof inboxConversationsSchema>;

export function parseInboxConversations(
  raw: unknown,
): InboxConversations | null {
  return Value.Check(inboxConversationsSchema, raw) ? raw : null;
}

export type WhatsAppAgentMode = "off" | "draft" | "answer";

export type WhatsAppIngressLimits = Readonly<{
  maxActiveCases: number;
  maxMessagesPerHour: number;
  dailyAgentTokenBudget: number;
  maxMessageBytes: number;
  maxActiveCaseMessages: number;
  maxActiveCaseBytes: number;
  debounceSeconds: number;
}>;

export type WhatsAppSettings = WhatsAppIngressLimits &
  Readonly<{
    relevantMessageTopics: string;
    automaticAcknowledgementText: string;
    agentMode: WhatsAppAgentMode;
    alwaysWaitTopics: string;
  }>;

export const WHATSAPP_LIMIT_BOUNDS = {
  maxActiveCases: { minimum: 1, maximum: 100 },
  maxMessagesPerHour: { minimum: 1, maximum: 1_000 },
  dailyAgentTokenBudget: { minimum: 1, maximum: 100_000_000 },
  maxMessageBytes: { minimum: 1, maximum: 65_536 },
  maxActiveCaseMessages: { minimum: 1, maximum: 1_000 },
  maxActiveCaseBytes: { minimum: 1, maximum: 1_048_576 },
  debounceSeconds: { minimum: 10, maximum: 30 },
} as const satisfies Readonly<
  Record<
    keyof WhatsAppIngressLimits,
    Readonly<{ minimum: number; maximum: number }>
  >
>;

export const WHATSAPP_DEFAULT_ALWAYS_WAIT_TOPICS =
  "allergy, allergies, allergic, allergen, nut, nuts, gluten";
