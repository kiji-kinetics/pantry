import { listInstalledAgentNames } from "@kiji-kinetics/agent/data/agent-operations";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { listWhatsAppAccountSettings } from "../whatsapp/accounts";
import { INSTALLED_AGENT, installedAgent } from "./mailboxes";

const NUMBERS = 20;

/** The WhatsApp numbers of the shop, and how the agent answers on each. */
export const whatsappAccountsRead = defineRead({
  id: "whatsapp_accounts.read",
  title: { en: "WhatsApp numbers", ja: "WhatsAppの番号" },
  description:
    "Read the WhatsApp numbers of the shop and how the agent helps on each one. agentMode off means that people answer alone, draft means that a person approves each reply, and answer means that the agent answers without a person. alwaysWaitTopics are the topics that always wait for a person, relevantTopics say which messages the agent takes, and acknowledgement is the text that a customer gets first. policy not_set means that nobody chose yet. A number with selectedAt null is found but not in use. It gives no chat; for that call inbox_conversations_read.",
  words: {
    en: "WhatsApp number, does the agent answer customers, automatic replies, WhatsApp settings, which topics wait for a person, allergy questions, support agent, first reply text",
    ja: "WhatsAppの番号、自動返信、エージェントはお客様に答えますか、WhatsAppの設定、人が答える話題、アレルギーの質問、最初の返信、サポート担当",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "whatsapp_accounts", id: null }),
  view: Type.Object(
    boundedList(
      "numbers",
      Type.Object({
        accountId: RECORD_ID,
        phoneNumber: writtenText("member", 40),
        name: writtenText("member", 200),
        health: oneOf([
          "pending",
          "healthy",
          "degraded",
          "unsubscribed",
          "revoked",
        ]),
        selectedAt: orNull(ISO_TIME),
        policy: oneOf(["not_set", "off", "on"]),
        agentMode: oneOf(["off", "draft", "answer"]),
        agent: INSTALLED_AGENT,
        alwaysWaitTopics: orNull(writtenText("member", 2_000)),
        relevantTopics: orNull(writtenText("member", 2_000)),
        acknowledgement: orNull(writtenText("member", 1_000)),
        limits: orNull(
          Type.Object({
            activeChats: Type.Integer(),
            messagesEachHour: Type.Integer(),
            tokensEachDay: Type.Integer(),
          }),
        ),
      }),
      NUMBERS,
    ),
  ),
  run: async ({ scope }: ReadContext<unknown>) => {
    const [accounts, names] = await Promise.all([
      listWhatsAppAccountSettings(scope),
      listInstalledAgentNames(scope.database, scope.organisationId),
    ]);
    return {
      kind: "found",
      view: {
        numbers: accounts
          .slice(0, NUMBERS)
          .map(({ account, policy, binding }) => {
            const on = policy.kind === "enabled" ? policy : null;
            return {
              accountId: account.integrationAccountId,
              phoneNumber: account.displayPhoneNumber,
              name: account.verifiedName,
              health: account.providerHealth.kind,
              selectedAt: isoTimeOrNull(account.selectedAt),
              policy:
                policy.kind === "disabled_by_default"
                  ? ("not_set" as const)
                  : on === null
                    ? ("off" as const)
                    : ("on" as const),
              agentMode: on?.agentMode ?? "off",
              agent: installedAgent(binding?.installationId ?? null, names),
              alwaysWaitTopics: on?.alwaysWaitTopics ?? null,
              relevantTopics: on?.relevantMessageTopics ?? null,
              acknowledgement: on?.automaticAcknowledgementText ?? null,
              limits:
                on === null
                  ? null
                  : {
                      activeChats: on.maxActiveCases,
                      messagesEachHour: on.maxMessagesPerHour,
                      tokensEachDay: on.dailyAgentTokenBudget,
                    },
            };
          }),
        more: accounts.length > NUMBERS,
      },
    };
  },
});
