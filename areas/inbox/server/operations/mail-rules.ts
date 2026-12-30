import { gmailConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { authorizeMailSource } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  parseMailOrganizationView,
  type MailMatch,
  type MailOrganizationCommand,
  type MailOrganizationView,
  type MailRule,
} from "@kiji-kinetics/control-api";
import { memberControlAuthority } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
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
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { readEmailMailboxAccount } from "../data/email-mailbox";
import {
  agentMailboxConnector,
  findInboxConnector,
} from "../mail-inbox/agent-mailbox-connector";

/**
 * The rules that sort the mail of one mailbox (INB-01, "Review Inbox rules"),
 * as operations (FND-12): a pause, a resume and the correction of one result.
 * The Inbox and the chat agent ask for the same step, and the Connector of the
 * mailbox makes the change, as before.
 *
 * No step here gives the classifier more to read: a person publishes the
 * rules on the page, with the consent of that page. A resume runs only the
 * rules that a person published, for the same readers of the mailbox.
 */

const ACCOUNT_ID = "^[A-Za-z0-9_:-]{1,128}$";
const MAIL_ID = "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$";
const OUTCOMES = ["matched", "not_matched", "needs_review"] as const;

const LABELS = {
  mailbox: { en: "Mailbox", ja: "メールボックス" },
  sorts: { en: "The rules sort new mail", ja: "ルールで新着メールを仕分ける" },
  rule: { en: "Rule", ja: "ルール" },
  result: { en: "Result for this message", ja: "このメールの判定" },
} as const satisfies Readonly<Record<string, Words>>;

const WORDS = {
  yes: { en: "yes", ja: "はい" },
  no: { en: "no", ja: "いいえ" },
} as const satisfies Readonly<Record<string, Words>>;

const RESULT_WORDS: Readonly<Record<MailMatch, Words>> = {
  matched: { en: "matches the rule", ja: "ルールに当てはまる" },
  not_matched: { en: "does not match the rule", ja: "ルールに当てはまらない" },
  needs_review: { en: "a person must look", ja: "人の確認が必要" },
};

const REFUSALS = {
  mail_rules_mailbox_missing: {
    status: 404,
    words: {
      en: "That mailbox is not connected, or you may not read its mail. Nothing changed.",
      ja: "そのメールボックスは接続されていないか、あなたはそのメールを読めません。変更していません。",
    },
    agent: "Call mailboxes_read for the mailboxes. Do not guess an accountId.",
  },
  mail_rules_none: {
    status: 409,
    words: {
      en: "This mailbox has no rules. A person writes and publishes them in the Inbox. Nothing changed.",
      ja: "このメールボックスにはルールがありません。ルールは受信トレイで人が作成して公開します。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  mail_rules_changed: {
    status: 409,
    words: {
      en: "The rules changed in the meantime. Read them again, then decide. Nothing changed.",
      ja: "その間にルールが変わりました。もう一度読み込んでから操作してください。変更していません。",
    },
    agent: "Call mail_rules_read, then call the tool one more time.",
  },
} as const;

const RESUME_REFUSALS = {
  mail_rules_republish_required: {
    status: 409,
    words: {
      en: "The connection of this mailbox changed after the rules were published. A person publishes the rules again in the Inbox. Nothing changed.",
      ja: "ルールの公開後に、このメールボックスの接続が変わりました。受信トレイで人がルールをもう一度公開してください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  mail_rules_classifier_not_ready: {
    status: 409,
    words: {
      en: "The mail classifier is not ready for this mailbox. A person checks it in the Inbox, under Review Inbox rules. Nothing changed.",
      ja: "このメールボックスでは、メールの分類を使う準備ができていません。受信トレイの「受信トレイのルールを確認」で人が確認してください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  mail_rules_mailbox_inactive: {
    status: 409,
    words: {
      en: "A rule of this mailbox needs its agent, and the agent is not on. A person turns it on in the Inbox first. Nothing changed.",
      ja: "このメールボックスのルールにはエージェントが必要ですが、エージェントがオンではありません。先に受信トレイで人がオンにしてください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
} as const;

type SharedRefusal = keyof typeof REFUSALS;
type ResumeRefusal = SharedRefusal | keyof typeof RESUME_REFUSALS;

const authority = {
  capability: CAPABILITY_KEYS.inboxConversationHandle,
  role: "admin",
  readRole: "viewer",
} as const;

// The input holds ids and a state. The card goes to the person who asked,
// who may read the mailbox.
const content = {
  scope: "inbox:mail-rules",
  reaches: "organisation",
  readers: "asker",
} as const;

const REVISION = Type.Integer({ minimum: 0, maximum: 1_000_000_000 });

const rulesInput = Type.Object(
  {
    accountId: Type.String({ pattern: ACCOUNT_ID }),
    // A page gives the revision that it showed. The agent gives null.
    expectedRevision: orNull(REVISION),
  },
  { additionalProperties: false },
);

const rulesOutcome = Type.Object(
  {
    accountId: Type.String({ pattern: ACCOUNT_ID }),
    state: oneOf(["published", "paused"]),
    revision: REVISION,
    /** False: the rules had this state already, and nothing was written. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type RulesOutcome = Readonly<{
  accountId: string;
  state: "published" | "paused";
  revision: number;
  changed: boolean;
}>;

type StepContext = OperationCardContext<Env>;
type MailAuthority = NonNullable<
  Awaited<ReturnType<typeof memberControlAuthority>>
>;

type Sorting = Readonly<{
  id: IntegrationAccountId;
  authority: MailAuthority;
  address: string;
  /** Null: no Connector ever worked for the mailbox, so it has no rule. */
  view: MailOrganizationView | null;
}>;

/**
 * The rules of one mailbox, for the person who asks. `missing`: no such
 * mailbox, or the person may not read its mail. It reserves no Connector.
 */
async function sortingOf(
  { env, scope, actor }: StepContext,
  accountId: string,
  messageIds: readonly string[] = [],
): Promise<Sorting | "missing" | "unavailable"> {
  const id = parseIntegrationAccountId(accountId);
  if (!id.ok || actor.kind !== "person") return "missing";
  const member = await memberControlAuthority({
    organisationId: scope.organisationId,
    executionScope: scope,
    membership: actor.member,
  });
  if (
    member === null ||
    (await authorizeMailSource(env, member, id.value)) === null
  )
    return "missing";
  const mailbox = await readEmailMailboxAccount({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId: id.value,
  });
  if (!mailbox.ok) return "missing";
  const found = {
    id: id.value,
    authority: member,
    address: mailbox.value.observedAddress,
  };
  const connector = await findInboxConnector(
    env,
    scope,
    gmailConnectorIdValue(id.value),
  );
  if (connector === null) return { ...found, view: null };
  const read = await connector.stub.readMailOrganization({
    identity: connector.identity,
    integrationAccountId: id.value,
    authority: member,
    messageIds: [...messageIds],
  });
  if (!read.ok)
    return read.error.code === "mail_inbox_not_found"
      ? "missing"
      : "unavailable";
  const view = parseMailOrganizationView(read.value);
  return view === null ? "unavailable" : { ...found, view };
}

/** The address of a mailbox is text of a person, so it is the value. */
function mailboxFact({ address }: Sorting): OperationFact {
  return { label: LABELS.mailbox, before: null, after: address, written: true };
}

type Sent =
  | Readonly<{ kind: "done" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "refused"; code: string }>;

/**
 * One command of the rules, as the Connector of the mailbox takes it. The
 * Connector checks the person, the readers of the mailbox and the revision
 * again, and it refuses before it writes.
 */
async function sendCommand(
  { env, scope }: OperationContext<Env>,
  { id, authority: member }: Sorting,
  command: MailOrganizationCommand,
): Promise<Sent> {
  const connector = await agentMailboxConnector(env, scope.organisationId, id);
  if (!connector.ok) return { kind: "unavailable" };
  const result = await connector.value.stub.manageMailOrganization({
    identity: connector.value.identity,
    integrationAccountId: id,
    authority: member,
    command,
  });
  if (result.ok) return { kind: "done" };
  // The Connector moved while the command ran: nobody knows its end.
  if (result.error.code === "connector_placement_conflict")
    throw new Error("The Connector of the mailbox did not confirm the change");
  return { kind: "refused", code: result.error.code };
}

type Open =
  | Readonly<{
      kind: "open";
      sorting: Sorting;
      rules: Exclude<MailOrganizationView["rules"], { kind: "empty" }>;
    }>
  | OperationRefused<SharedRefusal>
  | Readonly<{ kind: "unavailable" }>;

/** The published or paused rules of the mailbox, at the revision asked for. */
async function openRules(
  context: StepContext,
  accountId: string,
  expectedRevision: number | null,
  messageIds: readonly string[] = [],
): Promise<Open> {
  const sorting = await sortingOf(context, accountId, messageIds);
  if (sorting === "missing") return refused("mail_rules_mailbox_missing");
  if (sorting === "unavailable") return { kind: "unavailable" };
  const rules = sorting.view?.rules ?? null;
  if (rules === null || rules.kind === "empty")
    return refused("mail_rules_none");
  if (expectedRevision !== null && expectedRevision !== rules.revision)
    return refused("mail_rules_changed");
  return { kind: "open", sorting, rules };
}

/** A card with no read shows nothing: the run answers for the Connector. */
function cardRead(open: Readonly<{ kind: "unavailable" }>): never {
  throw new Error(`The rules of the mailbox are ${open.kind}`);
}

function sortsFact(now: boolean, then: boolean): OperationFact {
  return {
    label: LABELS.sorts,
    before: now ? WORDS.yes : WORDS.no,
    after: then ? WORDS.yes : WORDS.no,
  };
}

export const mailRulesPause = defineOperation({
  id: "mail_rules.pause",
  title: { en: "Pause the rules of a mailbox", ja: "メールのルールを一時停止" },
  description:
    "Pause the rules that sort the new mail of one mailbox, as a person does in the Inbox under Review Inbox rules. Give the accountId of mailboxes_read. " +
    "expectedRevision: null. The rules and each saved result stay; new mail is not sorted until a resume. The agent of the mailbox and its replies do not change. " +
    "Only when an admin or the owner asks.",
  input: rulesInput,
  outcome: rulesOutcome,
  refusals: REFUSALS,
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  content,
  // New mail is not sorted meanwhile, and a late supplier gets no look. A
  // resume starts at the mail of then, so it does not give that mail back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "mail_rules_read",
  card: async (
    context: StepContext,
    { accountId, expectedRevision },
  ): Promise<OperationCard<SharedRefusal>> => {
    const open = await openRules(context, accountId, expectedRevision);
    if (open.kind === "unavailable") return cardRead(open);
    if (open.kind !== "open") return open;
    return {
      kind: "card",
      facts: [
        mailboxFact(open.sorting),
        sortsFact(open.rules.kind === "published", false),
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The rules of the mailbox are paused. New mail is not sorted."
        : "The rules of the mailbox were paused already.",
    ja: ({ changed }) =>
      changed
        ? "メールのルールを一時停止しました。新着メールは仕分けません。"
        : "メールのルールはすでに一時停止中です。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId, expectedRevision },
  ): Promise<OperationRun<RulesOutcome, SharedRefusal>> => {
    const open = await openRules(context, accountId, expectedRevision);
    if (open.kind !== "open") return open;
    const { rules, sorting } = open;
    const paused = (revision: number, changed: boolean) =>
      ({
        kind: "done",
        outcome: { accountId, state: "paused", revision, changed },
      }) as const;
    if (rules.kind === "paused") return paused(rules.revision, false);
    const sent = await sendCommand(context, sorting, {
      kind: "pause",
      expectedRevision: rules.revision,
    });
    if (sent.kind === "done") return paused(rules.revision + 1, true);
    if (sent.kind === "unavailable") return sent;
    return sent.code === "mail_rule_revision_conflict"
      ? refused("mail_rules_changed")
      : { kind: "unavailable" };
  },
});

export const mailRulesResume = defineOperation({
  id: "mail_rules.resume",
  title: { en: "Resume the rules of a mailbox", ja: "メールのルールを再開" },
  description:
    "Let the paused rules of one mailbox sort new mail again, as a person does in the Inbox under Review Inbox rules. Give the accountId of mailboxes_read; mail_rules_read says paused. " +
    "expectedRevision: null. The rules are the ones that a person published: this tool writes no rule and changes none. Mail that came during the pause is not sorted. " +
    "Only when an admin or the owner asks.",
  input: rulesInput,
  outcome: rulesOutcome,
  refusals: { ...REFUSALS, ...RESUME_REFUSALS },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  content,
  // The classifier reads new mail again, and a rule can start a look into a
  // late supplier.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "mail_rules_read",
  card: async (
    context: StepContext,
    { accountId, expectedRevision },
  ): Promise<OperationCard<ResumeRefusal>> => {
    const open = await openRules(context, accountId, expectedRevision);
    if (open.kind === "unavailable") return cardRead(open);
    if (open.kind !== "open") return open;
    return {
      kind: "card",
      facts: [
        mailboxFact(open.sorting),
        sortsFact(open.rules.kind === "published", true),
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The rules of the mailbox sort new mail again."
        : "The rules of the mailbox were at work already.",
    ja: ({ changed }) =>
      changed
        ? "メールのルールを再開しました。新着メールを仕分けます。"
        : "メールのルールはすでに動いています。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId, expectedRevision },
  ): Promise<OperationRun<RulesOutcome, ResumeRefusal>> => {
    const open = await openRules(context, accountId, expectedRevision);
    if (open.kind !== "open") return open;
    const { rules, sorting } = open;
    const published = (revision: number, changed: boolean) =>
      ({
        kind: "done",
        outcome: { accountId, state: "published", revision, changed },
      }) as const;
    if (rules.kind === "published") return published(rules.revision, false);
    const sent = await sendCommand(context, sorting, {
      kind: "resume",
      expectedRevision: rules.revision,
    });
    if (sent.kind === "done") return published(rules.revision + 1, true);
    if (sent.kind === "unavailable") return sent;
    switch (sent.code) {
      case "mail_rule_revision_conflict":
        return refused("mail_rules_changed");
      case "mail_rules_republish_required":
        return refused("mail_rules_republish_required");
      case "mail_typesafe_unavailable":
      case "mail_classification_ineligible":
        return refused("mail_rules_classifier_not_ready");
      case "mailbox_identity_required":
      case "mail_action_mailbox_inactive":
        return refused("mail_rules_mailbox_inactive");
      default:
        // Gmail took no watch, or the Connector did not answer: no change.
        return { kind: "unavailable" };
    }
  },
});

type CorrectRefusal = SharedRefusal | "mail_classification_missing";

type CorrectOutcome = Readonly<{
  accountId: string;
  messageId: string;
  ruleId: string;
  outcome: MailMatch;
  before: MailMatch;
  changed: boolean;
}>;

const correctInput = Type.Object(
  {
    accountId: Type.String({ pattern: ACCOUNT_ID }),
    messageId: Type.String({ pattern: MAIL_ID }),
    ruleId: Type.String({ pattern: MAIL_ID }),
    outcome: oneOf(OUTCOMES),
    // A page gives the revision that it showed. The agent gives null.
    expectedRevision: orNull(REVISION),
  },
  { additionalProperties: false },
);

/** The result that the rules saved for one message and one rule. */
async function savedResult(
  context: StepContext,
  input: Readonly<{
    accountId: string;
    messageId: string;
    ruleId: string;
    expectedRevision: number | null;
  }>,
) {
  const open = await openRules(
    context,
    input.accountId,
    input.expectedRevision,
    [input.messageId],
  );
  if (open.kind !== "open") return open;
  const saved = (open.sorting.view?.classifications ?? []).find(
    (each) =>
      each.messageId === input.messageId && each.ruleId === input.ruleId,
  );
  const rule = open.rules.rules.find((each) => each.ruleId === input.ruleId);
  return saved === undefined || rule === undefined
    ? refused("mail_classification_missing" as const)
    : ({ ...open, saved, rule } as const);
}

/** What a person wrote for the rule: its category, or its instruction. */
function ruleText(rule: MailRule): string {
  return rule.kind === "categorize" ? rule.category : rule.instruction;
}

export const mailClassificationCorrect = defineOperation({
  id: "mail_classification.correct",
  title: {
    en: "Correct how a rule sorted a message",
    ja: "メールの判定を訂正",
  },
  description:
    "Correct the result that one rule of a mailbox saved for one message, as a person does in the Inbox with the result of a rule. " +
    "Give the accountId of mailboxes_read, the ruleId of mail_rules_read and the messageId of the message. outcome: matched, not_matched or needs_review. expectedRevision: null. " +
    "It changes the saved result only: it moves no mail in Gmail, sends nothing and changes no rule. Only when an admin or the owner asks.",
  input: correctInput,
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      messageId: Type.String({ pattern: MAIL_ID }),
      ruleId: Type.String({ pattern: MAIL_ID }),
      outcome: oneOf(OUTCOMES),
      before: oneOf(OUTCOMES),
      /** False: a person had saved this result already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    ...REFUSALS,
    mail_classification_missing: {
      status: 404,
      words: {
        en: "The rules saved no result for that message and that rule. Nothing changed.",
        ja: "そのメールとルールには、保存された判定がありません。変更していません。",
      },
      agent:
        "Check the ruleId with mail_rules_read and the messageId with the person. Do not guess an id.",
    },
  },
  subject: ({ messageId }) => ({ type: "mail_message", id: messageId }),
  authority,
  content,
  // The result then names a person as its source, and no step gives the
  // source of before back. So the person who asked decides.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "mail_classification.correct",
    input: ({ accountId, messageId, ruleId }, { before }) => ({
      accountId,
      messageId,
      ruleId,
      outcome: before,
      expectedRevision: null,
    }),
  },
  readBack: "mail_rules_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<CorrectRefusal>> => {
    const found = await savedResult(context, input);
    if (found.kind === "unavailable") return cardRead(found);
    if (found.kind !== "open") return found;
    return {
      kind: "card",
      facts: [
        mailboxFact(found.sorting),
        // The words of a rule are text of a person, so they are the value.
        {
          label: LABELS.rule,
          before: null,
          after: ruleText(found.rule),
          written: true,
        },
        {
          label: LABELS.result,
          before: RESULT_WORDS[found.saved.outcome],
          after: RESULT_WORDS[input.outcome],
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The result of the rule for this message is corrected."
        : "A person had saved this result already.",
    ja: ({ changed }) =>
      changed
        ? "このメールの判定を訂正しました。"
        : "この判定はすでに人が保存しています。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<CorrectOutcome, CorrectRefusal>> => {
    const found = await savedResult(context, input);
    if (found.kind !== "open") return found;
    const { accountId, messageId, ruleId, outcome } = input;
    const done = (changed: boolean) =>
      ({
        kind: "done",
        outcome: {
          accountId,
          messageId,
          ruleId,
          outcome,
          before: found.saved.outcome,
          changed,
        },
      }) as const;
    if (found.saved.outcome === outcome && found.saved.source === "operator")
      return done(false);
    const sent = await sendCommand(context, found.sorting, {
      kind: "correct",
      expectedRevision: found.rules.revision,
      messageId,
      ruleId,
      outcome,
    });
    if (sent.kind === "done") return done(true);
    if (sent.kind === "unavailable") return sent;
    switch (sent.code) {
      case "mail_rule_revision_conflict":
        return refused("mail_rules_changed");
      case "mail_classification_not_found":
        return refused("mail_classification_missing");
      default:
        return { kind: "unavailable" };
    }
  },
});
