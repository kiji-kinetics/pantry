import { listInstalledAgentNames } from "@kiji-kinetics/agent/data/agent-operations";
import { listIntegrationAccounts } from "@kiji-kinetics/connections/data/integration-account";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import {
  pausedMailboxMessageId,
  readAgentMailboxState,
  type AgentMailboxState,
} from "../mail-inbox/agent-mailbox-projection";
import { readMailRules } from "../mail-inbox/mail-rules";
import {
  readSenderSupplier,
  senderLinkAddress,
} from "../mail-inbox/sender-supplier-link";

const MAILBOXES = 20;
const RULES = 8;

/** An agent of the shop, by its installation. */
export const INSTALLED_AGENT = orNull(
  Type.Object({
    agentId: RECORD_ID,
    name: orNull(writtenText("member", 120)),
  }),
);

/** The mailboxes of the shop and the agent of each one. */
export const mailboxesRead = defineRead({
  id: "mailboxes.read",
  title: {
    en: "Mailboxes and their agent",
    ja: "メールボックスと担当エージェント",
  },
  description:
    "Read the connected mailboxes of the shop and the agent of each one: whether it reads new mail (on), what it does now, why it paused, its limits and its use. pausedMessageId is the message that is too large, which agent_mailbox_resume can skip. agentWork none means that no agent ever worked there. model says whether the shop accepted the terms of the model for mail: new mail waits until model is approved. connection reauth_required means that a person must sign in to Google again. It gives no mail; for that call inbox_conversations_read. Its accountId goes into mail_rules_read and mail_sender_supplier_read.",
  words: {
    en: "mailbox agent, is the email agent on, does the agent read our mail, why did the mail agent stop, paused mailbox, email address of the shop, Gmail connected, mail limits",
    ja: "メール担当エージェント、メールの自動返信は動いていますか、メールボックス、メールの接続、なぜ止まっていますか、店のメールアドレス、Gmail、メールの上限",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "mailboxes", id: null }),
  view: Type.Object(
    boundedList(
      "mailboxes",
      Type.Object({
        accountId: RECORD_ID,
        address: writtenText("member", 320),
        connection: CODE_WORD,
        on: Type.Boolean(),
        /** Set by a person, or null before the first choice. */
        policySince: orNull(ISO_TIME),
        limits: orNull(
          Type.Object({
            activeCases: Type.Integer(),
            messagesEachHour: Type.Integer(),
            tokensEachDay: Type.Integer(),
          }),
        ),
        agent: INSTALLED_AGENT,
        agentWork: oneOf([
          "none",
          "did_not_answer",
          "waiting",
          "scheduled",
          "evaluating",
          "paused",
          "off",
        ]),
        pausedBecause: orNull(CODE_WORD),
        /** The message that is too large, which a resume can skip. */
        pausedMessageId: orNull(RECORD_ID),
        pausedAt: orNull(ISO_TIME),
        lastLookedAt: orNull(ISO_TIME),
        use: orNull(
          Type.Object({
            activeCases: Type.Integer(),
            messagesLastHour: Type.Integer(),
            tokensToday: Type.Integer(),
          }),
        ),
        model: oneOf([
          "approved",
          "consent_needed",
          "not_reviewed",
          "unavailable",
        ]),
        modelName: orNull(writtenText("pantry", 160)),
      }),
      MAILBOXES,
    ),
  ),
  run: async (context: ReadContext<Env>) => {
    const { scope } = context;
    const accounts = (
      await listIntegrationAccounts({
        db: scope.database,
        organisationId: scope.organisationId,
      })
    ).filter(
      ({ provider, lifecycle }) =>
        provider === "gmail" && lifecycle.kind !== "revoked",
    );
    const [states, names] = await Promise.all([
      Promise.all(
        accounts
          .slice(0, MAILBOXES)
          .map(({ integrationAccountId }) =>
            readAgentMailboxState(context.env, scope, integrationAccountId),
          ),
      ),
      listInstalledAgentNames(scope.database, scope.organisationId),
    ]);
    return {
      kind: "found",
      view: {
        mailboxes: states
          .filter((state) => state !== null)
          .map((state) => mailboxView(state, names)),
        more: accounts.length > MAILBOXES,
      },
    };
  },
});

function mailboxView(
  { mailbox, account, binding, policy, runtime, model }: AgentMailboxState,
  names: ReadonlyMap<string, string>,
) {
  const status = runtime.kind === "read" ? runtime.status : null;
  const paused =
    status?.processing.kind === "paused" ? status.processing : null;
  return {
    accountId: account.integrationAccountId,
    address: mailbox.observedAddress,
    connection: account.lifecycle.kind,
    on: policy.kind === "enabled",
    policySince:
      policy.kind === "disabled_by_default"
        ? null
        : isoTime(policy.publishedAt),
    limits:
      policy.kind === "enabled"
        ? {
            activeCases: policy.maxActiveCases,
            messagesEachHour: policy.maxMessagesPerHour,
            tokensEachDay: policy.dailyTokenBudget,
          }
        : null,
    agent: installedAgent(binding?.installationId ?? null, names),
    agentWork:
      status === null
        ? runtime.kind === "unreachable"
          ? ("did_not_answer" as const)
          : ("none" as const)
        : status.disabledAt !== null
          ? ("off" as const)
          : status.processing.kind,
    pausedBecause: paused?.reason.kind ?? null,
    pausedMessageId: status === null ? null : pausedMailboxMessageId(status),
    pausedAt: isoTimeOrNull(paused?.pausedAt),
    lastLookedAt: isoTimeOrNull(status?.lastEvaluationStartedAt),
    use:
      status === null
        ? null
        : {
            activeCases: status.usage.activeCases,
            messagesLastHour: status.usage.admittedLastHour,
            tokensToday: status.usage.tokens.consumed,
          },
    model: model.kind,
    modelName:
      model.kind === "unavailable"
        ? null
        : model.kind === "not_reviewed"
          ? model.name
          : model.review.name,
  };
}

/** The agent of an installation, for a view. */
export function installedAgent(
  installationId: string | null,
  names: ReadonlyMap<string, string>,
) {
  return installationId === null
    ? null
    : { agentId: installationId, name: names.get(installationId) ?? null };
}

const MAILBOX_INPUT = { accountId: RECORD_ID } as const;

/** The rules that sort the mail of one mailbox. */
export const mailRulesRead = defineRead({
  id: "mail_rules.read",
  title: { en: "Rules of a mailbox", ja: "メールの仕分けルール" },
  description:
    "Read the rules that sort the new mail of one mailbox: the instruction of each rule, what it does (give the mail a category, put it first, or look into a late supplier), whether the rules run or are paused, and how much mail waits for them. Give the accountId of mailboxes_read. state none means that nobody made a rule. readiness says what is missing before the rules can run. Only a person who may read the mailbox gets an answer.",
  words: {
    en: "mail rules, email labels, categories, how is our mail sorted, priority mail, filter, which mail goes first, inbox rules, late supplier rule",
    ja: "メールのルール、仕分け、ラベル、分類、優先メール、フィルター、メールはどう分けられていますか、振り分け、メールに付けるラベル、自動でアーカイブするメール",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(MAILBOX_INPUT, { additionalProperties: false }),
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  view: Type.Object({
    accountId: RECORD_ID,
    state: oneOf(["none", "published", "paused"]),
    activeSince: orNull(ISO_TIME),
    readiness: orNull(
      oneOf([
        "ready",
        "typesafe_unavailable",
        "eligibility_required",
        "history_expired",
      ]),
    ),
    waiting: Type.Integer(),
    failed: Type.Integer(),
    stoppedByBudget: Type.Integer(),
    ...boundedList(
      "rules",
      Type.Object({
        ruleId: RECORD_ID,
        does: oneOf(["categorize", "prioritize", "investigate_supplier_delay"]),
        category: orNull(writtenText("member", 60)),
        instruction: writtenText("member", 1_000),
      }),
      RULES,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const accountId = parseIntegrationAccountId(input.accountId);
    if (!accountId.ok) return { kind: "missing" };
    const read = await readMailRules(
      context.env,
      readerOf(context),
      accountId.value,
    );
    if (read.kind !== "read") return read;
    const { view } = read;
    const rules =
      view === null || view.rules.kind === "empty" ? null : view.rules;
    return {
      kind: "found",
      view: {
        accountId: accountId.value,
        state: rules?.kind ?? ("none" as const),
        activeSince: isoTimeOrNull(rules?.activatedAt),
        readiness: view?.readiness ?? null,
        waiting: view?.pending ?? 0,
        failed: view?.failed ?? 0,
        stoppedByBudget: view?.budgetPaused ?? 0,
        rules: (rules?.rules ?? []).map((rule) => ({
          ruleId: rule.ruleId,
          does: rule.kind,
          category: rule.kind === "categorize" ? rule.category : null,
          instruction: rule.instruction,
        })),
        more: false,
      },
    };
  },
});

/** The supplier that the mail of one sender belongs to. */
export const mailSenderSupplierRead = defineRead({
  id: "mail_sender_supplier.read",
  title: { en: "Supplier of a mail sender", ja: "送信者の仕入先" },
  description:
    "Read which supplier the mail address of a sender is linked to in one mailbox. Give the accountId of mailboxes_read and the address of the sender. supplierId null means that a person linked the address to no supplier, so mail from it is not taken as mail of a supplier. The answer gives the id of the supplier, and the reads of the suppliers give its name. Only a person who may read the mailbox gets an answer.",
  words: {
    en: "who is this sender, which supplier sent this email, is this address linked to a supplier, supplier email address, link of a sender",
    ja: "このメールの仕入先、送信者は誰ですか、仕入先のメールアドレス、このアドレスは仕入先に紐づいていますか、差出人",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    {
      ...MAILBOX_INPUT,
      address: Type.String({ pattern: "^[^\\s<>]{3,320}$" }),
    },
    { additionalProperties: false },
  ),
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  view: Type.Object({
    accountId: RECORD_ID,
    address: writtenText("outside", 320),
    supplierId: orNull(RECORD_ID),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const address = senderLinkAddress(input.address);
    if (address === null)
      return { kind: "invalid", detail: "address is not a mail address." };
    const accountId = parseIntegrationAccountId(input.accountId);
    if (!accountId.ok) return { kind: "missing" };
    const read = await readSenderSupplier(
      context.env,
      readerOf(context),
      accountId.value,
      address,
    );
    return read.kind === "read"
      ? {
          kind: "found",
          view: {
            accountId: accountId.value,
            address,
            supplierId: read.link.supplierId,
          },
        }
      : read;
  },
});
