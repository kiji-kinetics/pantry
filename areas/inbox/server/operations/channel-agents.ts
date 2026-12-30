import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { setIntegrationAccountLifecycle } from "@kiji-kinetics/connections/data/integration-account";
import { readIntegrationAccountReasonCode } from "@kiji-kinetics/connections/data/integration-account-reads";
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
import {
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
} from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import {
  publishMailboxIngressPolicy,
  readMailboxIngressPolicy,
} from "../data/email-mailbox";
import {
  publishWhatsAppIngressPolicy,
  readWhatsAppIngressPolicy,
  readWhatsAppPhoneNumberAccount,
} from "../data/whatsapp";
import {
  agentMailboxConnector,
  emailLimitsFromPolicy,
  whatsappConnector,
  type AgentMailboxConnectorHandle,
} from "../mail-inbox/agent-mailbox-connector";
import {
  pausedMailboxMessageId,
  readAgentMailboxState,
  type AgentMailboxState,
} from "../mail-inbox/agent-mailbox-projection";
import { withdrawGmailModelConsentsWhenNoMailboxIsOn } from "../mail-inbox/gmail-inference-eligibility";

/**
 * The steps that stop or repair the agent of a mailbox or of a WhatsApp
 * number (INB-01), as operations (FND-12). The Inbox, the Integrations page
 * and the chat agent ask for the same step.
 *
 * No step here gives an agent more to read or to send: a mailbox is turned
 * on, bound to an agent and removed on its page, by a person.
 */

const ACCOUNT_ID = "^[A-Za-z0-9_:-]{1,128}$";
const MESSAGE_ID = "^[A-Za-z0-9_:.=-]{1,256}$";

const LABELS = {
  mailbox: { en: "Mailbox", ja: "メールボックス" },
  number: { en: "WhatsApp number", ja: "WhatsAppの番号" },
  reads: {
    en: "The agent reads new mail",
    ja: "エージェントが新着メールを読む",
  },
  answers: {
    en: "The agent helps on this number",
    ja: "エージェントがこの番号で対応する",
  },
  work: { en: "Work of the agent", ja: "エージェントの作業" },
  skip: {
    en: "Skip the message that is too large",
    ja: "大きすぎるメッセージを飛ばす",
  },
  check: { en: "Look for new mail", ja: "新着メールの確認" },
  connection: { en: "Connection", ja: "接続" },
} as const satisfies Readonly<Record<string, Words>>;

const WORDS = {
  yes: { en: "yes", ja: "はい" },
  no: { en: "no", ja: "いいえ" },
  paused: { en: "paused", ja: "一時停止中" },
  working: { en: "reads new mail", ja: "新着メールを読む" },
  now: { en: "now", ja: "今すぐ" },
  active: { en: "active", ja: "有効" },
  signIn: { en: "sign-in needed", ja: "サインインが必要" },
  broken: { en: "not working", ja: "停止中" },
} as const satisfies Readonly<Record<string, Words>>;

const MAILBOX_MISSING = {
  status: 404,
  words: {
    en: "That mailbox is not connected. Nothing changed.",
    ja: "そのメールボックスは接続されていません。変更していません。",
  },
  agent: "Call mailboxes_read for the mailboxes. Do not guess an accountId.",
} as const;

const MAILBOX_OFF = {
  status: 409,
  words: {
    en: "The agent of this mailbox is off. A person turns it on in the Inbox. Nothing changed.",
    ja: "このメールボックスのエージェントはオフです。受信トレイで人がオンにします。変更していません。",
  },
  agent: "Tell the person. Do not call the tool again in this turn.",
} as const;

const mailboxContent = {
  scope: "inbox:mailbox-agent",
  reaches: "organisation",
  readers: "asker",
} as const;

const authority = {
  capability: CAPABILITY_KEYS.channelAgentControl,
  role: "admin",
  readRole: "viewer",
} as const;

const mailboxInput = Type.Object(
  { accountId: Type.String({ pattern: ACCOUNT_ID }) },
  { additionalProperties: false },
);

type StepContext = OperationCardContext<Env>;

/** The mailbox of now. Null: the Organisation has no such mailbox. */
async function mailboxOf(
  { env, scope }: StepContext,
  accountId: string,
): Promise<Readonly<{
  id: IntegrationAccountId;
  state: AgentMailboxState;
}> | null> {
  const id = parseIntegrationAccountId(accountId);
  if (!id.ok) return null;
  const state = await readAgentMailboxState(env, scope, id.value);
  return state === null ? null : { id: id.value, state };
}

/** The address of a mailbox is text of a person, so it is the value. */
function mailboxFact({ mailbox }: AgentMailboxState): OperationFact {
  return {
    label: LABELS.mailbox,
    before: null,
    after: mailbox.observedAddress,
    written: true,
  };
}

/** Whether the Connector of the mailbox still reads new mail. */
function connectorReads({ runtime }: AgentMailboxState): boolean {
  return runtime.kind === "read" && runtime.status.disabledAt === null;
}

/** The policy of now, when a person turned the agent on. */
async function enabledPolicy(
  { scope }: StepContext,
  integrationAccountId: IntegrationAccountId,
) {
  const policy = await readMailboxIngressPolicy({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
    connectedAt: 0,
  });
  return policy.kind === "enabled" ? policy : null;
}

type OffRefusal = "agent_mailbox_missing" | "agent_mailbox_not_processing";

/**
 * What a step needs of a mailbox whose agent is on: its policy and its
 * Connector. A mailbox that is off or unknown refuses the step, and a
 * Connector that cannot be reached changed nothing.
 */
async function workingMailbox(
  context: StepContext,
  accountId: string,
): Promise<
  | Readonly<{
      kind: "open";
      id: IntegrationAccountId;
      policy: NonNullable<Awaited<ReturnType<typeof enabledPolicy>>>;
      connector: AgentMailboxConnectorHandle;
    }>
  | OperationRefused<OffRefusal>
  | Readonly<{ kind: "unavailable" }>
> {
  const id = parseIntegrationAccountId(accountId);
  if (!id.ok) return refused("agent_mailbox_missing");
  const policy = await enabledPolicy(context, id.value);
  if (policy === null)
    return refused(
      (await mailboxOf(context, accountId)) === null
        ? "agent_mailbox_missing"
        : "agent_mailbox_not_processing",
    );
  const connector = await agentMailboxConnector(
    context.env,
    context.scope.organisationId,
    id.value,
  );
  return connector.ok
    ? { kind: "open", id: id.value, policy, connector: connector.value }
    : { kind: "unavailable" };
}

type TurnOffRefusal = "agent_mailbox_missing";

export const agentMailboxTurnOff = defineOperation({
  id: "agent_mailbox.turn_off",
  title: {
    en: "Turn off the agent of a mailbox",
    ja: "メールボックスのエージェントをオフにする",
  },
  description:
    "Turn off the agent of one connected mailbox, as a person does in the Inbox. Give an accountId from mailboxes_read. " +
    "The agent then reads no new mail of this mailbox and writes no reply. The mailbox stays connected, and its mail stays in Gmail. " +
    "No tool turns the agent on again: a person does that in the Inbox, and accepts the terms of the mail model again when no other mailbox is on. Only when an admin or the owner asks.",
  input: mailboxInput,
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      /** False: the agent was off already, and nothing was written. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: { agent_mailbox_missing: MAILBOX_MISSING },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  // An id: the input holds no text.
  content: mailboxContent,
  // Customers get no reply of the agent after it, and only a person turns
  // the agent on again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "mailboxes_read",
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<TurnOffRefusal>> => {
    const found = await mailboxOf(context, accountId);
    if (found === null) return refused("agent_mailbox_missing");
    return {
      kind: "card",
      facts: [
        mailboxFact(found.state),
        {
          label: LABELS.reads,
          before: found.state.policy.kind === "enabled" ? WORDS.yes : WORDS.no,
          after: WORDS.no,
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The agent of the mailbox is off. It reads no new mail."
        : "The agent of the mailbox was off already.",
    ja: ({ changed }) =>
      changed
        ? "メールボックスのエージェントをオフにしました。新着メールは読みません。"
        : "メールボックスのエージェントはすでにオフです。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<
    OperationRun<
      Readonly<{ accountId: string; changed: boolean }>,
      TurnOffRefusal
    >
  > => {
    const { env, scope, now } = context;
    const found = await mailboxOf(context, accountId);
    if (found === null) return refused("agent_mailbox_missing");
    const { id, state } = found;
    const on = state.policy.kind === "enabled";
    // A step that stopped half way left the Connector on: it is finished.
    if (!on && !connectorReads(state))
      return { kind: "done", outcome: { accountId, changed: false } };
    const connector = await agentMailboxConnector(
      env,
      scope.organisationId,
      id,
    );
    if (!connector.ok) return { kind: "unavailable" };
    // The Connector stops first, so that the agent never reads mail under a
    // policy that says off.
    const disabled = await connector.value.stub.disableEmailProcessing({
      identity: connector.value.identity,
      now,
    });
    if (!disabled.ok) return { kind: "unavailable" };
    if (on) {
      const published = await publishMailboxIngressPolicy({
        db: scope.database,
        organisationId: scope.organisationId,
        integrationAccountId: id,
        environment: state.mailbox.environment,
        request: { kind: "disabled_by_operator" },
        publishedBy: context.actor.member.userId,
        now,
      });
      // The agent reads no mail, and the policy is not saved: not known. The
      // same step again saves it.
      if (!published.ok)
        throw new Error("The policy of the mailbox was not saved");
    }
    await withdrawGmailModelConsentsWhenNoMailboxIsOn({
      db: scope.database,
      organisationId: scope.organisationId,
      now,
    });
    return { kind: "done", outcome: { accountId, changed: true } };
  },
});

type ResumeRefusal =
  | "agent_mailbox_missing"
  | "agent_mailbox_not_processing"
  | "agent_mailbox_not_paused"
  | "agent_mailbox_skip_target_invalid";

export const agentMailboxResume = defineOperation({
  id: "agent_mailbox.resume",
  title: {
    en: "Resume the agent of a mailbox",
    ja: "メールボックスのエージェントを再開する",
  },
  description:
    "Let the agent of one mailbox work again after it paused, as a person does in the Inbox or on the Integrations page. Give an accountId from mailboxes_read, where agentWork is paused. " +
    "skipMessageId: null to try the same mail again. When pausedBecause says that a message or an attachment is too large, give pausedMessageId of mailboxes_read: the agent then skips that one message, and the message stays in Gmail. " +
    "Only when an admin or the owner asks.",
  input: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      skipMessageId: orNull(Type.String({ pattern: MESSAGE_ID })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      /** False: the agent was not paused, and nothing was written. */
      changed: Type.Boolean(),
      skipped: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    agent_mailbox_missing: MAILBOX_MISSING,
    agent_mailbox_not_processing: MAILBOX_OFF,
    agent_mailbox_not_paused: {
      status: 409,
      words: {
        en: "The agent of this mailbox is not paused. Nothing changed.",
        ja: "このメールボックスのエージェントは一時停止していません。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    agent_mailbox_skip_target_invalid: {
      status: 422,
      words: {
        en: "The agent did not pause at that message, so it cannot skip it. Nothing changed.",
        ja: "エージェントはそのメッセージで止まっていないため、飛ばせません。変更していません。",
      },
      agent:
        "Call mailboxes_read and give its pausedMessageId, or null when it has none.",
    },
  },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  // Two ids: the input holds no text.
  content: mailboxContent,
  // The agent then answers customers again, and a skipped message gets no
  // answer of the agent.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "mailboxes_read",
  card: async (
    context: StepContext,
    { accountId, skipMessageId },
  ): Promise<OperationCard<ResumeRefusal>> => {
    const found = await mailboxOf(context, accountId);
    if (found === null) return refused("agent_mailbox_missing");
    const { state } = found;
    if (state.policy.kind !== "enabled")
      return refused("agent_mailbox_not_processing");
    const paused =
      state.runtime.kind === "read" &&
      state.runtime.status.processing.kind === "paused";
    // A Connector that did not answer decides in the run.
    if (state.runtime.kind === "read" && !paused)
      return refused("agent_mailbox_not_paused");
    if (
      skipMessageId !== null &&
      state.runtime.kind === "read" &&
      pausedMailboxMessageId(state.runtime.status) !== skipMessageId
    )
      return refused("agent_mailbox_skip_target_invalid");
    return {
      kind: "card",
      facts: [
        mailboxFact(state),
        { label: LABELS.work, before: WORDS.paused, after: WORDS.working },
        ...(skipMessageId === null
          ? []
          : [{ label: LABELS.skip, before: null, after: WORDS.yes }]),
      ],
    };
  },
  say: {
    en: ({ changed, skipped }) =>
      !changed
        ? "The agent of the mailbox was not paused."
        : skipped
          ? "The agent works again. It skipped one message, which stays in Gmail."
          : "The agent of the mailbox works again.",
    ja: ({ changed, skipped }) =>
      !changed
        ? "メールボックスのエージェントは一時停止していません。"
        : skipped
          ? "エージェントを再開しました。メッセージを1件飛ばしました。そのメッセージはGmailに残ります。"
          : "メールボックスのエージェントを再開しました。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId, skipMessageId },
  ): Promise<
    OperationRun<
      Readonly<{ accountId: string; changed: boolean; skipped: boolean }>,
      ResumeRefusal
    >
  > => {
    const { now } = context;
    const open = await workingMailbox(context, accountId);
    if (open.kind !== "open") return open;
    const { policy, connector } = open;
    const resumed = await connector.stub.resumeEmailProcessing({
      identity: connector.identity,
      policyVersion: policy.policyVersion,
      limits: emailLimitsFromPolicy(policy),
      skipProviderMessageId: skipMessageId,
      now,
    });
    if (resumed.ok)
      return {
        kind: "done",
        outcome: { accountId, changed: true, skipped: skipMessageId !== null },
      };
    switch (resumed.error.code) {
      // The agent works already: a second run of the same step finds this.
      case "connector_email_not_paused":
        return {
          kind: "done",
          outcome: { accountId, changed: false, skipped: false },
        };
      case "connector_email_skip_target_invalid":
        return refused("agent_mailbox_skip_target_invalid");
      default:
        return { kind: "unavailable" };
    }
  },
});

type CheckRefusal = "agent_mailbox_missing" | "agent_mailbox_not_processing";

/** The id of one check, from the key of the call: a second run is the same check. */
async function checkIdOf(key: string): Promise<string> {
  const hex = await sha256Hex(`agent_mailbox.check\u0000${key}`);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

export const agentMailboxCheck = defineOperation({
  id: "agent_mailbox.check",
  title: {
    en: "Look for new mail now",
    ja: "新着メールを今すぐ確認する",
  },
  description:
    "Ask Gmail now if one mailbox has new mail, as Check now does in the Inbox. Give an accountId from mailboxes_read. " +
    "Gmail tells Pantry about new mail by itself, so use this only when the person says that a mail is late. The agent of the mailbox then reads the new mail as usual. " +
    "result scheduled: the agent reads at the time at. result observed: Pantry knew this mail already. Only when an admin or the owner asks.",
  input: mailboxInput,
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      result: oneOf(["scheduled", "observed"]),
      /** When the agent reads the new mail. Null for observed. */
      at: orNull(ISO_TIME),
    },
    { additionalProperties: false },
  ),
  refusals: {
    agent_mailbox_missing: MAILBOX_MISSING,
    agent_mailbox_not_processing: MAILBOX_OFF,
  },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  // An id: the input holds no text.
  content: mailboxContent,
  // The agent can then answer a customer earlier, and nothing takes that back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "mailboxes_read",
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<CheckRefusal>> => {
    const found = await mailboxOf(context, accountId);
    if (found === null) return refused("agent_mailbox_missing");
    if (found.state.policy.kind !== "enabled")
      return refused("agent_mailbox_not_processing");
    return {
      kind: "card",
      facts: [
        mailboxFact(found.state),
        { label: LABELS.check, before: null, after: WORDS.now },
      ],
    };
  },
  say: {
    en: ({ result }) =>
      result === "scheduled"
        ? "The agent reads the new mail of the mailbox now."
        : "Pantry had the mail of this mailbox already. Nothing new came.",
    ja: ({ result }) =>
      result === "scheduled"
        ? "エージェントがメールボックスの新着メールを読みます。"
        : "このメールボックスに新しいメールはありません。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<
    OperationRun<
      Readonly<{
        accountId: string;
        result: "scheduled" | "observed";
        at: string | null;
      }>,
      CheckRefusal
    >
  > => {
    const { now } = context;
    const open = await workingMailbox(context, accountId);
    if (open.kind !== "open") return open;
    const { id, connector } = open;
    const checked = await connector.stub.checkEmailChange({
      identity: connector.identity,
      integrationAccountId: id,
      checkId: await checkIdOf(context.key),
      now,
    });
    // Gmail or the Connector gave no answer: no new mail was admitted.
    if (!checked.ok) return { kind: "unavailable" };
    switch (checked.value.kind) {
      case "scheduled":
        return {
          kind: "done",
          outcome: {
            accountId,
            result: "scheduled",
            at: isoTime(checked.value.at),
          },
        };
      // `duplicate`: the Connector has this check already, from the first run.
      case "observed":
      case "duplicate":
        return {
          kind: "done",
          outcome: { accountId, result: "observed", at: null },
        };
      case "inactive":
        return refused("agent_mailbox_not_processing");
    }
  },
});

type ReconnectRefusal =
  "agent_mailbox_missing" | "agent_mailbox_not_processing";

export const agentMailboxReconnect = defineOperation({
  id: "agent_mailbox.reconnect",
  title: {
    en: "Start a mailbox again after a broken connection",
    ja: "接続が切れたメールボックスを再開する",
  },
  description:
    "Start the agent of one mailbox again after its connection to Gmail broke and a person signed in to Google again, as Reconnect does on the Integrations page. Give an accountId from mailboxes_read. " +
    "It changes no setting and no limit of the mailbox. When Gmail can no longer give the mail of the outage, the agent starts with the mail of now: cursorReset says so. " +
    "It cannot sign in to Google: when connection is reauth_required, tell the person to sign in on the Integrations page first. Only when an admin or the owner asks.",
  input: mailboxInput,
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      /** True: the agent starts with the mail of now. */
      cursorReset: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    agent_mailbox_missing: MAILBOX_MISSING,
    agent_mailbox_not_processing: MAILBOX_OFF,
  },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  // An id: the input holds no text.
  content: mailboxContent,
  // The agent then answers customers again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "mailboxes_read",
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<ReconnectRefusal>> => {
    const found = await mailboxOf(context, accountId);
    if (found === null) return refused("agent_mailbox_missing");
    const { state } = found;
    if (state.policy.kind !== "enabled")
      return refused("agent_mailbox_not_processing");
    const lifecycle = state.account.lifecycle.kind;
    return {
      kind: "card",
      facts: [
        mailboxFact(state),
        {
          label: LABELS.connection,
          before:
            lifecycle === "active"
              ? WORDS.active
              : lifecycle === "reauth_required"
                ? WORDS.signIn
                : WORDS.broken,
          after: WORDS.active,
        },
      ],
    };
  },
  say: {
    en: ({ cursorReset }) =>
      cursorReset
        ? "The mailbox works again. The agent starts with the mail of now."
        : "The mailbox works again. The agent reads the mail of the outage.",
    ja: ({ cursorReset }) =>
      cursorReset
        ? "メールボックスを再開しました。エージェントは今後のメールから読みます。"
        : "メールボックスを再開しました。エージェントは停止中のメールも読みます。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<
    OperationRun<
      Readonly<{ accountId: string; cursorReset: boolean }>,
      ReconnectRefusal
    >
  > => {
    const { scope, now } = context;
    const open = await workingMailbox(context, accountId);
    if (open.kind !== "open") return open;
    const { id, policy, connector } = open;
    // How the mailbox broke decides how it is repaired. A credential that
    // expired leaves the cursor valid, so the next evaluation catches up on
    // the outage. A cursor that Gmail can no longer serve takes a new floor.
    const cursorReset =
      (await readIntegrationAccountReasonCode(
        scope.database,
        scope.organisationId,
        id,
      )) === "gmail_history_expired";
    const lifecycle = (kind: "active" | "degraded") =>
      setIntegrationAccountLifecycle({
        db: scope.database,
        organisationId: scope.organisationId,
        integrationAccountId: id,
        lifecycle:
          kind === "active"
            ? { kind }
            : { kind, reasonCode: "gmail_history_expired" },
        now,
      });
    // A new floor needs the credential of the mailbox, and the Connector
    // gets it only for an active account. So the account is active first,
    // and it is as before when the Connector refuses.
    if (cursorReset) await lifecycle("active");
    const activated = await connector.stub.reconnectEmailProcessing({
      identity: connector.identity,
      integrationAccountId: id,
      policyVersion: policy.policyVersion,
      limits: emailLimitsFromPolicy(policy),
      resetCursor: cursorReset,
      now,
    });
    // Gmail refused the credential or the watch: the mailbox stays as it was.
    if (!activated.ok) {
      if (cursorReset) await lifecycle("degraded");
      return { kind: "unavailable" };
    }
    if (!cursorReset) await lifecycle("active");
    return { kind: "done", outcome: { accountId, cursorReset } };
  },
});

type WhatsAppTurnOffRefusal =
  "whatsapp_account_missing" | "whatsapp_account_unselected";

export const whatsappAccountTurnOff = defineOperation({
  id: "whatsapp_account.turn_off",
  title: {
    en: "Turn off the agent of a WhatsApp number",
    ja: "WhatsAppの番号のエージェントをオフにする",
  },
  description:
    "Turn off the agent of one WhatsApp number of the shop, as a person does on the Integrations page. Give an accountId from whatsapp_accounts_read. " +
    "The agent then answers no customer on this number and drafts no reply: people answer alone. The number stays connected. " +
    "No tool turns the agent on again: a person does that in the Inbox. Only when an admin or the owner asks.",
  input: mailboxInput,
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      /** False: the agent was off already, and nothing was written. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    whatsapp_account_missing: {
      status: 404,
      words: {
        en: "That WhatsApp number is not connected. Nothing changed.",
        ja: "そのWhatsAppの番号は接続されていません。変更していません。",
      },
      agent:
        "Call whatsapp_accounts_read for the numbers. Do not guess an accountId.",
    },
    whatsapp_account_unselected: {
      status: 409,
      words: {
        en: "The shop does not use this WhatsApp number, so it has no agent. Nothing changed.",
        ja: "この番号は店で使われていないため、エージェントはいません。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
  },
  subject: ({ accountId }) => ({ type: "whatsapp_account", id: accountId }),
  authority,
  // An id: the input holds no text.
  content: {
    scope: "inbox:whatsapp-agent",
    reaches: "organisation",
    readers: "asker",
  },
  // Customers get no reply of the agent after it, and only a person turns
  // the agent on again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "whatsapp_accounts_read",
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<WhatsAppTurnOffRefusal>> => {
    const found = await whatsappNumberOf(context, accountId);
    if (found === null) return refused("whatsapp_account_missing");
    if (found.account.selectedAt === null)
      return refused("whatsapp_account_unselected");
    return {
      kind: "card",
      facts: [
        {
          label: LABELS.number,
          before: null,
          after: found.account.displayPhoneNumber,
          written: true,
        },
        {
          label: LABELS.answers,
          before: found.on ? WORDS.yes : WORDS.no,
          after: WORDS.no,
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The agent of the WhatsApp number is off. People answer alone."
        : "The agent of the WhatsApp number was off already.",
    ja: ({ changed }) =>
      changed
        ? "WhatsAppの番号のエージェントをオフにしました。人が対応します。"
        : "WhatsAppの番号のエージェントはすでにオフです。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<
    OperationRun<
      Readonly<{ accountId: string; changed: boolean }>,
      WhatsAppTurnOffRefusal
    >
  > => {
    const { env, scope, now } = context;
    const found = await whatsappNumberOf(context, accountId);
    if (found === null) return refused("whatsapp_account_missing");
    if (found.account.selectedAt === null)
      return refused("whatsapp_account_unselected");
    if (!found.on)
      return { kind: "done", outcome: { accountId, changed: false } };
    const connector = await whatsappConnector(
      env,
      scope.organisationId,
      found.id,
    );
    if (!connector.ok) return { kind: "unavailable" };
    // The Connector stops first, so that the agent never answers under a
    // policy that says off.
    const disabled = await connector.value.stub.disableWhatsAppProcessing({
      identity: connector.value.identity,
      now,
    });
    if (!disabled.ok) return { kind: "unavailable" };
    const published = await publishWhatsAppIngressPolicy({
      db: scope.database,
      organisationId: scope.organisationId,
      integrationAccountId: found.id,
      environment: found.account.environment,
      request: { kind: "disabled_by_operator" },
      publishedBy: context.actor.member.userId,
      now,
    });
    // The agent answers nobody, and the policy is not saved: not known. The
    // same step again saves it.
    if (!published.ok)
      throw new Error("The policy of the WhatsApp number was not saved");
    return { kind: "done", outcome: { accountId, changed: true } };
  },
});

/** The WhatsApp number of now. Null: the Organisation has no such number. */
async function whatsappNumberOf({ scope }: StepContext, accountId: string) {
  const id = parseIntegrationAccountId(accountId);
  if (!id.ok) return null;
  const target = {
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId: id.value,
  };
  const [account, policy] = await Promise.all([
    readWhatsAppPhoneNumberAccount(target),
    readWhatsAppIngressPolicy({ ...target, connectedAt: 0 }),
  ]);
  return account.ok
    ? { id: id.value, account: account.value, on: policy.kind === "enabled" }
    : null;
}
