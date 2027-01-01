import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { organisationServices } from "@kiji-kinetics/area-organisation-contract/server/organisation-services";
import { disableSlackOrganisationConnection } from "@kiji-kinetics/authority/slack/installation-store";
import {
  disableIntegrationAccount,
  listIntegrationAccounts,
  resolveIntegrationAccount,
  switchDefaultIntegrationAccount,
  type IntegrationAccount,
  type IntegrationProvider,
} from "@kiji-kinetics/connections/data/integration-account";
import { versionedOperationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import {
  defineOperation,
  OVERTAKEN,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type Words,
  type Attempt,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { refreshAccountResources } from "../account-resources";
import { connectionParts } from "../contract/connection-parts";

const ACCOUNT_ID = Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" });

const LABELS = {
  account: { en: "Account", ja: "アカウント" },
  service: { en: "Service", ja: "サービス" },
  state: { en: "State", ja: "状態" },
  stops: { en: "Stops to work", ja: "使えなくなること" },
  deleted: { en: "Pantry deletes", ja: "Pantryが削除するもの" },
  again: { en: "To use it again", ja: "もう一度使うには" },
  main: { en: "Main account", ja: "メインのアカウント" },
  list: { en: "List of its contents", ja: "内容の一覧" },
} as const satisfies Readonly<Record<string, Words>>;

const STATES: Readonly<Record<IntegrationAccount["lifecycle"]["kind"], Words>> =
  {
    connecting: { en: "connecting", ja: "接続中" },
    pending_activation: { en: "not active yet", ja: "有効化待ち" },
    active: { en: "connected", ja: "接続済み" },
    degraded: { en: "connected, with a problem", ja: "接続済み（問題あり）" },
    reauth_required: { en: "sign-in needed", ja: "サインインが必要" },
    disabled: { en: "off", ja: "オフ" },
    revoked: { en: "removed", ja: "削除済み" },
  };

const SERVICES: Readonly<
  Record<
    IntegrationProvider,
    Readonly<{ name: string; stops: Words; deletes: Words }>
  >
> = {
  gmail: {
    name: "Gmail",
    stops: {
      en: "Pantry reads no new mail of this mailbox, and sends and drafts no reply from it.",
      ja: "このメールボックスの新着メールを読まず、返信の送信も下書きもしません。",
    },
    deletes: {
      en: "its access and the sorting of its mail. The mail stays in Gmail.",
      ja: "アクセス権とメールの分類。メールはGmailに残ります。",
    },
  },
  google_drive: {
    name: "Google Drive",
    stops: {
      en: "Pantry reads no file of this Drive.",
      ja: "このドライブのファイルを読みません。",
    },
    deletes: {
      en: "its access and what Pantry read from its files. The files stay in Google Drive.",
      ja: "アクセス権と、ファイルから読み取った内容。ファイルはGoogle Driveに残ります。",
    },
  },
  slack: {
    name: "Slack",
    stops: {
      en: "The agent does not answer or post in this Slack workspace.",
      ja: "このSlackワークスペースで、エージェントは返信も投稿もしません。",
    },
    deletes: {
      en: "its access and its channels in Pantry. The messages stay in Slack.",
      ja: "アクセス権と、Pantryに登録したチャンネル。メッセージはSlackに残ります。",
    },
  },
  square: {
    name: "Square",
    stops: {
      en: "The shop takes no card payment and gives no card refund on Square Terminal.",
      ja: "Square Terminalでのカード決済と返金ができません。",
    },
    deletes: {
      en: "its access and the list of its locations and card readers. The sales stay.",
      ja: "アクセス権と、店舗と端末の一覧。売上の記録は残ります。",
    },
  },
  whatsapp: {
    name: "WhatsApp",
    stops: {
      en: "Pantry receives no customer message on this number and sends no reply.",
      ja: "この番号でお客様のメッセージを受け取らず、返信もしません。",
    },
    deletes: {
      en: "its access, and the reply drafts and the links between customers and Cases of this number.",
      ja: "アクセス権、返信の下書き、この番号のお客様とケースのつながり。",
    },
  },
  gmo_aozora: {
    name: "GMO Aozora Net Bank",
    stops: {
      en: "The shop pays no supplier through this bank account.",
      ja: "この銀行口座から仕入先への支払いができません。",
    },
    deletes: {
      en: "its access. The records of the payments stay.",
      ja: "アクセス権。支払いの記録は残ります。",
    },
  },
  wise: {
    name: "Wise",
    stops: {
      en: "The shop pays no supplier through this Wise account.",
      ja: "このWiseアカウントから仕入先への支払いができません。",
    },
    deletes: {
      en: "its access. The records of the payments stay.",
      ja: "アクセス権。支払いの記録は残ります。",
    },
  },
};

const CONNECT_AGAIN: Words = {
  en: "a person connects it again on the Integrations page",
  ja: "「連携」ページで人がもう一度接続します",
};
const REFRESH: Words = {
  en: "Pantry reads it from the service again",
  ja: "サービスから読み直します",
};

const NOT_FOUND = {
  status: 404,
  words: {
    en: "That account is not connected to the shop. Nothing changed.",
    ja: "そのアカウントは店舗に接続されていません。変更していません。",
  },
  agent:
    "Call integration_accounts_read and use an accountId from its list. Do not guess one.",
} as const satisfies OperationRefusal;

const NOT_ACTIVE = {
  status: 409,
  words: {
    en: "That account is not active now. Connect it again on the Integrations page. Nothing changed.",
    ja: "そのアカウントは現在有効ではありません。「連携」ページで接続し直してください。変更していません。",
  },
  agent:
    "Tell the person to connect it again on the Integrations page. No tool connects an account.",
} as const satisfies OperationRefusal;

const ACCOUNT_STEP = {
  input: Type.Object(
    { accountId: ACCOUNT_ID },
    { additionalProperties: false },
  ),
  subject: ({ accountId }: Readonly<{ accountId: string }>) => ({
    type: "integration_account",
    id: accountId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.integrationAccountChange,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "integrations:accounts",
    reaches: "organisation",
    readers: "every_member",
  },
  repeat: "value",
  readBack: "integration_accounts_read",
} as const;

const CHANGED = Type.Object(
  { accountId: ACCOUNT_ID, changed: Type.Boolean() },
  { additionalProperties: false },
);

type AccountChange = Readonly<{ accountId: string; changed: boolean }>;

type StepContext = OperationCardContext<Env>;

function target({ scope }: Pick<StepContext, "scope">) {
  return { db: scope.database, organisationId: scope.organisationId };
}

async function accountOf(
  context: StepContext,
  accountId: string,
): Promise<IntegrationAccount | null> {
  const id = parseIntegrationAccountId(accountId);
  if (!id.ok) return null;
  const account = await resolveIntegrationAccount({
    ...target(context),
    integrationAccountId: id.value,
  });
  return account.ok ? account.value : null;
}

function nameFacts(account: IntegrationAccount): readonly OperationFact[] {
  return [
    {
      label: LABELS.account,
      before: null,
      after: account.displayName,
      written: true,
    },
    {
      label: LABELS.service,
      before: null,
      after: SERVICES[account.provider].name,
    },
  ];
}

function endFacts(
  account: IntegrationAccount,
  next: "disabled" | "revoked",
): readonly OperationFact[] {
  const { lifecycle, provider, isDefaultForProvider } = account;
  const { stops, deletes } = SERVICES[provider];
  return [
    ...nameFacts(account),
    {
      label: LABELS.state,
      before: STATES[lifecycle.kind],
      after: STATES[next],
    },
    { label: LABELS.stops, before: null, after: stops },
    ...(isDefaultForProvider
      ? [
          {
            label: LABELS.main,
            before: { en: "yes", ja: "はい" },
            after: { en: "no", ja: "いいえ" },
          },
        ]
      : []),
    ...(next === "revoked"
      ? [{ label: LABELS.deleted, before: null, after: deletes }]
      : []),
    { label: LABELS.again, before: null, after: CONNECT_AGAIN },
  ];
}

const VERSION_TRIES = 3;

async function stopAccount(
  context: OperationContext<Env>,
  account: IntegrationAccount,
  mailbox: "stand_down" | "erase",
): Promise<"stopped" | "overtaken" | "unavailable"> {
  const { env, scope, actor, now } = context;
  const { integrationAccountId, organisationId } = account;
  const teardown = await connectionParts
    .use()
    .mailbox.tearDownAgentMailboxForRemoval(
      env,
      scope,
      integrationAccountId,
      mailbox,
    );
  if (teardown.kind === "connector_unavailable") return "unavailable";
  if (account.provider === "slack")
    await disableSlackOrganisationConnection(env.DB, {
      organisationId,
      integrationAccountId,
      now,
    });
  if (account.lifecycle.kind === "disabled") return "stopped";
  for (let tries = 0; tries < VERSION_TRIES; tries += 1) {
    const stopped = await disableIntegrationAccount({
      ...target(context),
      integrationAccountId,
      replacementIntegrationAccountId: null,
      disabledByUserId: actor.member.userId,
      reasonCode: "merchant_disabled",
      mutation: await versionedOperationMutation(
        context,
        "provider.account.disable",
        { accountId: integrationAccountId },
      ),
      now,
    });
    if (stopped.ok) return "stopped";
    if (stopped.error.code === "integration_account_inactive")
      return "overtaken";
    if (stopped.error.code !== "configuration_version_conflict")
      throw new Error(`The account did not stop: ${stopped.error.code}`);
  }
  throw new Error("The account did not stop: the configuration changed");
}

export const integrationAccountDisable = defineOperation({
  id: "integration_account.disable",
  title: {
    en: "Turn off a connected account",
    ja: "接続したアカウントをオフにする",
  },
  description:
    "Turn off one connected account of the shop, such as Square, Slack, Gmail, Google Drive or WhatsApp, as Disable does on the Integrations page. Give an accountId from integration_accounts_read. " +
    "Everything that uses the account stops at once. Its records stay in Pantry. No tool turns it on again: a person connects it again on the Integrations page. To delete it from Pantry, use integration_account_remove. Only when the person asks to stop or turn off the account.",
  words: {
    en: "stop Square, turn off Slack, disconnect Gmail, pause an integration, switch off WhatsApp, stop using this account, disable integration",
    ja: "Squareを止める、Slackをオフにする、Gmailの接続を切る、連携を止める、WhatsAppを停止、アカウントを無効にする",
  },
  ...ACCOUNT_STEP,
  outcome: CHANGED,
  refusals: { integration_account_not_found: NOT_FOUND },
  level: 3,
  undo: { kind: "final" },
  next: "If the person wants the account again, tell them to connect it on the Integrations page.",
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<"integration_account_not_found", AccountChange>> => {
    const account = await accountOf(context, accountId);
    if (account === null || account.lifecycle.kind === "revoked")
      return refused("integration_account_not_found");
    const facts = endFacts(account, "disabled");
    return account.lifecycle.kind === "disabled"
      ? { kind: "unchanged", facts, outcome: { accountId, changed: false } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The account is off. Pantry does not use it now."
        : "The account was off already.",
    ja: ({ changed }) =>
      changed
        ? "アカウントをオフにしました。Pantryはこのアカウントを使いません。"
        : "アカウントはすでにオフです。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<Attempt<AccountChange, "integration_account_not_found">> => {
    const account = await accountOf(context, accountId);
    if (account === null || account.lifecycle.kind === "revoked")
      return refused("integration_account_not_found");
    if (account.lifecycle.kind === "disabled")
      return { kind: "done", outcome: { accountId, changed: false } };
    const end = await stopAccount(context, account, "stand_down");
    return end === "stopped"
      ? { kind: "done", outcome: { accountId, changed: true } }
      : { kind: end };
  },
});

const REMOVAL_REFUSALS = {
  integration_account_not_found: NOT_FOUND,
  provider_attempt_in_progress: {
    status: 409,
    words: {
      en: "A person connects this account right now. Finish or cancel that first. Nothing changed.",
      ja: "現在このアカウントを接続中です。先に接続を完了するか、取り消してください。変更していません。",
    },
  },
  provider_connection_corrupt: {
    status: 409,
    words: {
      en: "Pantry cannot read the connection of this account, so it cannot delete it safely. Nothing changed.",
      ja: "このアカウントの接続情報を読み取れないため、安全に削除できません。変更していません。",
    },
    agent: "Tell the person to ask Kiji support. Do not try again.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type RemovalRefusal = keyof typeof REMOVAL_REFUSALS;

async function removalBlocker(
  { env, scope }: StepContext,
  account: IntegrationAccount,
): Promise<RemovalRefusal | null> {
  return organisationServices.use().readAccountRemovalBlocker({
    db: scope.database,
    directory: env.DB,
    account,
  });
}

export const integrationAccountRemove = defineOperation({
  id: "integration_account.remove",
  title: {
    en: "Remove a connected account",
    ja: "接続したアカウントを削除",
  },
  description:
    "Remove one connected account from Pantry, as Remove does on the Integrations page. Give an accountId from integration_accounts_read. " +
    "Everything that uses the account stops at once, and Pantry deletes its access and the data that came only through it. Nobody can undo it: a person must connect the account again from the start. To stop an account and keep its data, use integration_account_disable. Only when the person asks to remove or delete the account.",
  words: {
    en: "delete the integration, remove Square, remove the Slack workspace, delete the mailbox connection, forget this account, take the account away",
    ja: "連携を削除、Squareを削除、Slackワークスペースを外す、メールの接続を消す、アカウントを消す",
  },
  ...ACCOUNT_STEP,
  outcome: CHANGED,
  refusals: REMOVAL_REFUSALS,
  level: 3,
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<RemovalRefusal, AccountChange>> => {
    const account = await accountOf(context, accountId);
    if (account === null) return refused("integration_account_not_found");
    if (account.lifecycle.kind === "revoked")
      return {
        kind: "unchanged",
        facts: [
          {
            label: LABELS.state,
            before: STATES.revoked,
            after: STATES.revoked,
          },
        ],
        outcome: { accountId, changed: false },
      };
    const blocker = await removalBlocker(context, account);
    return blocker === null
      ? { kind: "card", facts: endFacts(account, "revoked") }
      : refused(blocker);
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The account is removed. Pantry deleted its access."
        : "The account was removed already.",
    ja: ({ changed }) =>
      changed
        ? "アカウントを削除しました。アクセス権も削除しました。"
        : "アカウントはすでに削除されています。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<Attempt<AccountChange, RemovalRefusal>> => {
    const account = await accountOf(context, accountId);
    if (account === null) return refused("integration_account_not_found");
    if (account.lifecycle.kind === "revoked")
      return { kind: "done", outcome: { accountId, changed: false } };
    const blocker = await removalBlocker(context, account);
    if (blocker !== null) return refused(blocker);
    const end = await stopAccount(context, account, "erase");
    if (end !== "stopped") return { kind: end };
    const { env, actor, now } = context;
    const removed = await organisationServices.use().removeIntegrationAccount({
      ...target(context),
      directory: env.DB,
      integrationAccountId: account.integrationAccountId,
      removedByUserId: actor.member.userId,
      mutation: await versionedOperationMutation(
        context,
        "provider.account.remove",
        { accountId },
      ),
      now,
    });
    if (!removed.ok) {
      if (
        removed.error.code === "configuration_version_conflict" ||
        removed.error.code === "integration_account_not_disabled"
      )
        return OVERTAKEN;
      throw new Error(`The account is off and stays: ${removed.error.code}`);
    }
    return { kind: "done", outcome: { accountId, changed: true } };
  },
});

const DEFAULT_REFUSALS = {
  integration_account_not_found: NOT_FOUND,
  default_account_target_inactive: NOT_ACTIVE,
  default_account_target_incapable: {
    status: 409,
    words: {
      en: "That workspace does not hold the channel that the shop uses for its messages. Choose the channel there first. Nothing changed.",
      ja: "そのワークスペースには、店舗のメッセージに使うチャンネルがありません。先にチャンネルを選んでください。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type DefaultRefusal = keyof typeof DEFAULT_REFUSALS;

type DefaultSet = AccountChange & Readonly<{ before: string | null }>;

async function mainAccountBeside(
  context: StepContext,
  { provider, environment }: IntegrationAccount,
): Promise<IntegrationAccount | null> {
  const accounts = await listIntegrationAccounts(target(context));
  return (
    accounts.find(
      (each) =>
        each.isDefaultForProvider &&
        each.provider === provider &&
        each.environment === environment,
    ) ?? null
  );
}

export const integrationAccountDefaultSet = defineOperation({
  id: "integration_account.default_set",
  title: {
    en: "Choose the main account of a service",
    ja: "サービスのメインのアカウントを選ぶ",
  },
  description:
    "Choose which account Pantry uses for a service when the shop has more than one, as Make default does on the Integrations page. Give an accountId from integration_accounts_read. The other account stays connected. Only an active account can be the main account.",
  words: {
    en: "make default, main Square account, use the other Slack workspace, primary account, switch default integration",
    ja: "デフォルトにする、メインのアカウント、別のSlackを使う、主なアカウントを変える",
  },
  ...ACCOUNT_STEP,
  outcome: Type.Object(
    {
      accountId: ACCOUNT_ID,
      changed: Type.Boolean(),
      before: orNull(ACCOUNT_ID),
    },
    { additionalProperties: false },
  ),
  refusals: DEFAULT_REFUSALS,
  level: 2,
  undo: {
    kind: "operation",
    id: "integration_account.default_set",
    input: (_input, { before }) =>
      before === null ? null : { accountId: before },
  },
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<DefaultRefusal, DefaultSet>> => {
    const account = await accountOf(context, accountId);
    if (account === null) return refused("integration_account_not_found");
    if (account.lifecycle.kind !== "active")
      return refused("default_account_target_inactive");
    const main = await mainAccountBeside(context, account);
    const facts: readonly OperationFact[] = [
      {
        label: LABELS.service,
        before: null,
        after: SERVICES[account.provider].name,
      },
      {
        label: LABELS.main,
        before: main?.displayName ?? null,
        after: account.displayName,
        written: true,
      },
    ];
    return account.isDefaultForProvider
      ? {
          kind: "unchanged",
          facts,
          outcome: { accountId, changed: false, before: accountId },
        }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "Pantry uses this account for the service now."
        : "This account was the main account already.",
    ja: ({ changed }) =>
      changed
        ? "このサービスでは、このアカウントを使います。"
        : "すでにメインのアカウントです。",
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<Attempt<DefaultSet, DefaultRefusal>> => {
    const account = await accountOf(context, accountId);
    if (account === null) return refused("integration_account_not_found");
    const switched = await switchDefaultIntegrationAccount({
      ...target(context),
      nextIntegrationAccountId: account.integrationAccountId,
      changedByUserId: context.actor.member.userId,
      mutation: await versionedOperationMutation(
        context,
        "provider.account.set_default_for_provider",
        { accountId },
      ),
      now: context.now,
    });
    if (switched.ok)
      return {
        kind: "done",
        outcome: {
          accountId,
          changed: true,
          before: switched.value.previousIntegrationAccountId,
        },
      };
    switch (switched.error.code) {
      case "default_account_unchanged":
        return {
          kind: "done",
          outcome: { accountId, changed: false, before: accountId },
        };
      case "configuration_version_conflict":
        return OVERTAKEN;
      case "integration_account_inactive":
        return refused("default_account_target_inactive");
      case "integration_account_corrupt":
        throw new Error("The integration account is not readable");
      default:
        return refused(switched.error.code);
    }
  },
});

const RESOURCES_REFUSALS = {
  integration_account_not_found: NOT_FOUND,
  integration_account_inactive: NOT_ACTIVE,
  provider_account_ineligible: {
    status: 409,
    words: {
      en: "Pantry keeps a list of contents only for Slack and Square. Nothing changed.",
      ja: "内容の一覧があるのはSlackとSquareだけです。変更していません。",
    },
  },
  provider_credential_unavailable: {
    status: 409,
    words: {
      en: "Pantry has no access to this account now. Connect it again on the Integrations page. Nothing changed.",
      ja: "現在このアカウントにアクセスできません。「連携」ページで接続し直してください。変更していません。",
    },
    agent:
      "Tell the person to connect it again on the Integrations page. No tool connects an account.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type ResourcesRefusal = keyof typeof RESOURCES_REFUSALS;

type ResourcesRefreshed = AccountChange & Readonly<{ found: number }>;

const LISTED_PROVIDERS: ReadonlySet<IntegrationProvider> = new Set([
  "slack",
  "square",
]);

export const integrationAccountResourcesRefresh = defineOperation({
  id: "integration_account.resources_refresh",
  title: {
    en: "Read the contents of an account again",
    ja: "アカウントの内容を読み直す",
  },
  description:
    "Read the contents of one connected Slack or Square account from the service again: the channels of Slack, or the locations and card readers of Square. Give an accountId from integration_accounts_read. Use it when a new channel, location or card reader is missing in account_resources_read. It changes nothing in Slack or Square.",
  words: {
    en: "refresh Square locations, new card reader is missing, channel is not in the list, reload channels, update devices of Square",
    ja: "Squareの店舗を更新、新しい端末が出ない、チャンネルが一覧にない、チャンネルを読み直す",
  },
  ...ACCOUNT_STEP,
  outcome: Type.Object(
    {
      accountId: ACCOUNT_ID,
      changed: Type.Boolean(),
      found: Type.Integer({ minimum: 0 }),
    },
    { additionalProperties: false },
  ),
  refusals: RESOURCES_REFUSALS,
  level: 2,
  undo: { kind: "final" },
  readBack: "account_resources_read",
  card: async (
    context: StepContext,
    { accountId },
  ): Promise<OperationCard<ResourcesRefusal>> => {
    const account = await accountOf(context, accountId);
    if (account === null) return refused("integration_account_not_found");
    if (account.lifecycle.kind !== "active")
      return refused("integration_account_inactive");
    if (!LISTED_PROVIDERS.has(account.provider))
      return refused("provider_account_ineligible");
    return {
      kind: "card",
      facts: [
        ...nameFacts(account),
        { label: LABELS.list, before: null, after: REFRESH },
      ],
    };
  },
  say: {
    en: ({ changed, found }) =>
      changed
        ? `The list is new. It holds ${found}.`
        : `The list did not change. It holds ${found}.`,
    ja: ({ changed, found }) =>
      changed
        ? `一覧を更新しました。${found}件あります。`
        : `一覧に変更はありません。${found}件あります。`,
  },
  run: async (
    context: OperationContext<Env>,
    { accountId },
  ): Promise<Attempt<ResourcesRefreshed, ResourcesRefusal>> => {
    const account = await accountOf(context, accountId);
    if (account === null) return refused("integration_account_not_found");
    const { env, scope, now } = context;
    const refreshed = await refreshAccountResources({
      env,
      scope,
      integrationAccountId: account.integrationAccountId,
      fetcher: context.guard(runtimeFetch),
      mutation: () =>
        versionedOperationMutation(context, "provider.resource.refresh", {
          accountId,
        }),
      now,
    });
    if (refreshed.ok)
      return { kind: "done", outcome: { accountId, ...refreshed.value } };
    return refreshed.error.code === "provider_unavailable"
      ? { kind: "unavailable" }
      : refused(refreshed.error.code);
  },
});
