import { organisationBooksHoldPurge } from "@kiji-kinetics/area-books-contract/server/ledger-access";
import {
  ORGANISATION_NAME_MAX,
  ORGANISATION_NAME_MIN,
  readOrganisationName,
} from "@kiji-kinetics/control-api";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { versionedOperationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import { signalChat } from "@kiji-kinetics/conversation/chat/signals";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  OVERTAKEN,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type Attempt,
  type NotDone,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { assertNever } from "@kiji-kinetics/std";
import {
  deleteArchivedOrganisation,
  readOrganisationState,
  renameOrganisation,
  restoreOrganisation,
} from "@kiji-kinetics/tenancy/data/organisation-lifecycle";
import { Type } from "typebox";
import { archiveWithPlan } from "../data/archive";
import {
  LABELS,
  nameFact,
  ORGANISATION_STEP,
  SHOP_STATE,
  STATE_WORDS,
} from "./organisation-step";

const REFUSALS = {
  organisation_rename_request_invalid: {
    status: 422,
    words: {
      en: `The name needs ${ORGANISATION_NAME_MIN} to ${ORGANISATION_NAME_MAX} characters. Nothing changed.`,
      ja: `名前は${ORGANISATION_NAME_MIN}〜${ORGANISATION_NAME_MAX}文字で入力してください。変更していません。`,
    },
  },
  shop_state: SHOP_STATE,
  billing_provider_unavailable: {
    status: 409,
    words: {
      en: "Stripe did not answer, so the plan could not stop. The shop is not archived. Try again.",
      ja: "Stripe が応答しないため、プランを停止できませんでした。アーカイブしていません。もう一度お試しください。",
    },
  },
  books_archive_required: {
    status: 409,
    words: {
      en: "The shop has books. Archive the shop, download the books and answer the question about them on the Organisations page. Then delete. Nothing was deleted.",
      ja: "この店には帳簿があります。組織のページで、アーカイブしてから帳簿をダウンロードし、確認に回答した後で削除してください。何も削除していません。",
    },
  },
  organisation_purge_started: {
    status: 409,
    words: {
      en: "The data of this shop is deleted now, so it cannot come back.",
      ja: "この店のデータは削除が始まっているため、元に戻せません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;
type CardContext = OperationCardContext<Env>;
type StepContext = OperationContext<Env>;
type NotChanged = NotDone<Refusal>;

const STEP = { ...ORGANISATION_STEP, refusals: REFUSALS } as const;
const NO_INPUT = Type.Object({}, { additionalProperties: false });
const CHANGED = Type.Object(
  { changed: Type.Boolean() },
  { additionalProperties: false },
);
type Changed = Readonly<{ changed: boolean }>;

async function readShop({ scope }: Pick<CardContext, "scope">) {
  const shop = await readOrganisationState(scope);
  if (shop === null) throw new Error("The Organisation has no state");
  return shop;
}

type Shop = Awaited<ReturnType<typeof readShop>>;

const ended = ({ purgeAfter }: Shop, now: number): boolean =>
  purgeAfter !== null && purgeAfter <= now;

type ChangeError = Extract<
  | Awaited<ReturnType<typeof renameOrganisation>>
  | Awaited<ReturnType<typeof archiveWithPlan>>
  | Awaited<ReturnType<typeof restoreOrganisation>>
  | Awaited<ReturnType<typeof deleteArchivedOrganisation>>,
  { ok: false }
>["error"];

function notChanged({ code }: ChangeError): NotChanged {
  switch (code) {
    case "billing_provider_unavailable":
    case "organisation_purge_started":
      return refused(code);
    case "organisation_lifecycle_conflict":
    case "organisation_archive_authority_conflict":
      return refused("shop_state");
    case "organisation_not_found":
    case "organisation_placement_conflict":
      return { kind: "unavailable" };
    case "configuration_version_conflict":
      return OVERTAKEN;
    default:
      return assertNever(code);
  }
}

export const organisationRename = defineOperation({
  ...STEP,
  id: "organisation.rename",
  title: { en: "Rename the organisation", ja: "組織の名前を変更" },
  description:
    "Give the shop a new name. Kiji Pantry then shows that name on each page, in the chats and in the invitations. The web addresses stay the same. Use the exact name that the person gave. Only the owner can rename the shop.",
  words: {
    en: "change the name of our shop, rename the organisation, new company name, rebrand, fix a typing mistake in the shop name",
    ja: "店の名前を変える、組織名を変更、会社名を変更、店名の誤字を直す",
  },
  authority: { ...STEP.authority, role: "owner" },
  level: 3,
  input: Type.Object(
    {
      name: textLimit(
        Type.String({ minLength: 1, maxLength: ORGANISATION_NAME_MAX + 40 }),
      ),
    },
    { additionalProperties: false },
  ),
  check: ({ name }) =>
    readOrganisationName(name) === null
      ? "organisation_rename_request_invalid"
      : null,
  outcome: CHANGED,
  undo: { kind: "final" },
  card: async (
    context: CardContext,
    { name },
  ): Promise<OperationCard<Refusal, Changed>> => {
    const before = (await readShop(context)).name;
    const after = name.trim();
    const facts = [
      { label: LABELS.name, before, after, written: true },
    ] as const;
    return before === after
      ? { kind: "unchanged", facts, outcome: { changed: false } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed ? "The new name is saved." : "The shop has this name already.",
    ja: ({ changed }) =>
      changed ? "新しい名前を保存しました。" : "すでにこの名前です。",
  },
  run: async (
    context: StepContext,
    input,
  ): Promise<Attempt<Changed, Refusal>> => {
    const { env, scope, actor, now } = context;
    const name = input.name.trim();
    if ((await readShop(context)).name === name)
      return { kind: "done", outcome: { changed: false } };
    const renamed = await renameOrganisation({
      directory: env.DB,
      execution: scope,
      actorUserId: actor.member.userId,
      name,
      mutation: await versionedOperationMutation(
        context,
        "organisation.rename",
        input,
      ),
      now,
    });
    if (!renamed.ok) return notChanged(renamed.error);
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome: { changed: true } };
  },
});

async function archiveShop(
  context: StepContext,
  input: unknown,
): Promise<NotChanged | null> {
  const { env, scope, actor, now } = context;
  const archived = await archiveWithPlan(env, {
    execution: scope,
    actorUserId: actor.member.userId,
    mutation: await versionedOperationMutation(
      context,
      "organisation.archive",
      input,
    ),
    reasonCode: "merchant_archived",
    now,
  });
  return archived.ok ? null : notChanged(archived.error);
}

const KEPT_FOR: OperationFact = {
  label: { en: "Pantry keeps the data for", ja: "データを保存する期間" },
  before: null,
  after: { en: "30 days, then deletes it", ja: "30日間（その後に削除）" },
};

const STOPS: OperationFact = {
  label: { en: "What stops now", ja: "停止するもの" },
  before: null,
  after: {
    en: "The agents, the connected apps and the plan",
    ja: "エージェント、接続したアプリ、プラン",
  },
};

const ARCHIVED = Type.Object(
  {
    state: oneOf(["archived"] as const),
    before: oneOf(["configuring", "activating", "active", "archived"] as const),
  },
  { additionalProperties: false },
);
type Archived = Readonly<{
  state: "archived";
  before: "configuring" | "activating" | "active" | "archived";
}>;

export const organisationArchive = defineOperation({
  ...STEP,
  id: "organisation.archive",
  title: { en: "Archive the organisation", ja: "組織をアーカイブ" },
  description:
    "Close the whole shop in Kiji Pantry. The agents stop, the connected apps are disconnected, and the paid plan ends. You stop too, and this chat ends. The owner or an admin can bring the shop back for 30 days on the Organisations page. Then Pantry deletes the data. Only when the person asks to archive or close the whole organisation. To close the shop for some days, use shop_hours_change.",
  words: {
    en: "close the shop for good, archive the organisation, stop using Pantry, leave Pantry, cancel our account, shut down the business",
    ja: "組織をアーカイブする、閉店する、Pantryの利用をやめる、解約する、アカウントを閉じる",
  },
  level: 4,
  input: NO_INPUT,
  outcome: ARCHIVED,
  undo: { kind: "operation", id: "organisation.restore", input: () => ({}) },
  card: async (
    context: CardContext,
  ): Promise<OperationCard<Refusal, Archived>> => {
    const { name, lifecycle } = await readShop(context);
    if (lifecycle === "purging" || lifecycle === "purged")
      return refused("organisation_purge_started");
    const facts = [
      nameFact(name),
      {
        label: LABELS.state,
        before: STATE_WORDS[lifecycle],
        after: STATE_WORDS.archived,
      },
      STOPS,
      KEPT_FOR,
    ] as const;
    if (lifecycle === "archived")
      return {
        kind: "unchanged",
        facts,
        outcome: { state: "archived", before: "archived" },
      };
    return lifecycle === "activating"
      ? refused("shop_state")
      : { kind: "card", facts };
  },
  say: {
    en: ({ before }) =>
      before === "archived"
        ? "The shop was archived already."
        : "The shop is archived. You can restore it for 30 days.",
    ja: ({ before }) =>
      before === "archived"
        ? "すでにアーカイブ済みです。"
        : "アーカイブしました。30日以内であれば元に戻せます。",
  },
  run: async (
    context: StepContext,
    input,
  ): Promise<Attempt<Archived, Refusal>> => {
    const { lifecycle } = await readShop(context);
    if (lifecycle === "purging" || lifecycle === "purged")
      return refused("organisation_purge_started");
    const stopped =
      lifecycle === "archived" ? null : await archiveShop(context, input);
    return (
      stopped ?? {
        kind: "done",
        outcome: { state: "archived", before: lifecycle },
      }
    );
  },
});

const RESTORED = Type.Object(
  {
    state: oneOf(["configuring", "activating", "active"] as const),
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);
type Restored = Readonly<{
  state: "configuring" | "activating" | "active";
  changed: boolean;
}>;

export const organisationRestore = defineOperation({
  ...STEP,
  id: "organisation.restore",
  title: { en: "Restore the organisation", ja: "組織を元に戻す" },
  description:
    "Bring an archived shop back to its setup. No agent runs in an archived shop, so a person does this on the Organisations page.",
  authority: { ...STEP.authority, capability: null },
  humanOnly: "approval",
  level: 4,
  input: NO_INPUT,
  outcome: RESTORED,
  undo: { kind: "operation", id: "organisation.archive", input: () => ({}) },
  card: async (
    context: CardContext,
  ): Promise<OperationCard<Refusal, Restored>> => {
    const shop = await readShop(context);
    const { name, lifecycle } = shop;
    switch (lifecycle) {
      case "configuring":
      case "activating":
      case "active":
        return {
          kind: "unchanged",
          facts: [nameFact(name)],
          outcome: { state: lifecycle, changed: false },
        };
      case "purging":
      case "purged":
        return refused("organisation_purge_started");
      case "archived":
        return ended(shop, context.now)
          ? refused("organisation_purge_started")
          : {
              kind: "card",
              facts: [
                nameFact(name),
                {
                  label: LABELS.state,
                  before: STATE_WORDS.archived,
                  after: STATE_WORDS.configuring,
                },
              ],
            };
      default:
        return assertNever(lifecycle);
    }
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The shop is back. Connect the apps again to finish the setup."
        : "The shop is not archived.",
    ja: ({ changed }) =>
      changed
        ? "組織を元に戻しました。アプリをもう一度接続して設定を完了してください。"
        : "この組織はアーカイブされていません。",
  },
  run: async (
    context: StepContext,
    input,
  ): Promise<Attempt<Restored, Refusal>> => {
    const { env, scope, actor, now } = context;
    const { lifecycle } = await readShop(context);
    if (
      lifecycle === "configuring" ||
      lifecycle === "activating" ||
      lifecycle === "active"
    )
      return { kind: "done", outcome: { state: lifecycle, changed: false } };
    const restored = await restoreOrganisation({
      directory: env.DB,
      execution: scope,
      actorUserId: actor.member.userId,
      mutation: await versionedOperationMutation(
        context,
        "organisation.restore",
        input,
      ),
      now,
    });
    if (!restored.ok) return notChanged(restored.error);
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome: { state: "configuring", changed: true } };
  },
});

const DELETED = Type.Object(
  { state: oneOf(["deleted"] as const), changed: Type.Boolean() },
  { additionalProperties: false },
);
type Deleted = Readonly<{ state: "deleted"; changed: boolean }>;

const holdsBooks = ({ env, scope }: Pick<CardContext, "env" | "scope">) =>
  organisationBooksHoldPurge(env, scope.database, scope.organisationId);

export const organisationDelete = defineOperation({
  ...STEP,
  id: "organisation.delete",
  title: { en: "Delete the organisation", ja: "組織を削除" },
  description:
    "Delete the whole shop and its data for ever. Nobody can bring it back. The agents stop, the connected apps are disconnected, and the paid plan ends. You stop too, and this chat ends. A shop with books must be archived first, and a person downloads the books on the Organisations page. Only when the owner asks to delete the organisation in clear words. If the person only wants to stop, offer organisation_archive, which they can take back for 30 days.",
  words: {
    en: "delete the organisation, delete all our data, erase the shop, remove our account for ever, right to be forgotten",
    ja: "組織を削除する、データをすべて消す、店を完全に削除、アカウントを消去する",
  },
  authority: { ...STEP.authority, role: "owner" },
  level: 4,
  input: NO_INPUT,
  outcome: DELETED,
  undo: { kind: "final" },
  card: async (
    context: CardContext,
  ): Promise<OperationCard<Refusal, Deleted>> => {
    const shop = await readShop(context);
    const { name, lifecycle } = shop;
    const facts = [
      nameFact(name),
      {
        label: LABELS.state,
        before: STATE_WORDS[lifecycle],
        after: { en: "Deleted for ever", ja: "完全に削除" },
      },
      STOPS,
    ] as const;
    if (ended(shop, context.now))
      return {
        kind: "unchanged",
        facts,
        outcome: { state: "deleted", changed: false },
      };
    if (await holdsBooks(context)) return refused("books_archive_required");
    return lifecycle === "activating"
      ? refused("shop_state")
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The shop is deleted. Pantry removes its data now."
        : "The shop was deleted already.",
    ja: ({ changed }) =>
      changed
        ? "組織を削除しました。データの消去を開始します。"
        : "すでに削除済みです。",
  },
  run: async (
    context: StepContext,
    input,
  ): Promise<Attempt<Deleted, Refusal>> => {
    const { env, scope, actor, now } = context;
    const shop = await readShop(context);
    if (ended(shop, now))
      return { kind: "done", outcome: { state: "deleted", changed: false } };
    if (await holdsBooks(context)) return refused("books_archive_required");
    const stopped =
      shop.lifecycle === "archived" ? null : await archiveShop(context, input);
    if (stopped !== null) return stopped;
    const deleted = await deleteArchivedOrganisation({
      directory: env.DB,
      execution: scope,
      actorUserId: actor.member.userId,
      mutation: await versionedOperationMutation(
        context,
        "organisation.delete",
        input,
      ),
      now,
    });
    return deleted.ok
      ? { kind: "done", outcome: { state: "deleted", changed: true } }
      : notChanged(deleted.error);
  },
});
